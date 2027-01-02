const test=require('node:test');const assert=require('node:assert/strict');
const C=require('../source/core');const {makeNoteAdapter}=require('../source/note');
test('query rejects blank and excessive search strings',()=>{assert.throws(()=>C.queryText('  '));assert.throws(()=>C.queryText('a'.repeat(201)));assert.equal(C.queryText(' test '),'test');});
test('HTTPS input rejects script, local-file and credential schemes',()=>{for(const u of ['http://example.com/a','file:///a','javascript:alert(1)','https://user:pass@example.com/a','https://example.com/a b'])assert.equal(C.https(u),'');assert.equal(C.https('https://example.com/a?q=1'),'https://example.com/a?q=1');});
test('query parameters are encoded and page size is bounded',()=>{const u=new URL(C.commonsURL('trees & sky',{gsroffset:4,continue:'gsroffset||'}));assert.equal(u.searchParams.get('gsrsearch'),'trees & sky');assert.equal(u.searchParams.get('gsrlimit'),'4');assert.equal(u.searchParams.get('gsroffset'),'4');});
test('Commons detail requests a bounded raster render',()=>{assert.equal(new URL(C.commonsDetailURL(123)).searchParams.get('iiurlwidth'),'1600');assert.throws(()=>C.commonsDetailURL(-1));});
test('HTML source metadata becomes plain text, including entities',()=>{assert.equal(C.clean('<b>A &amp; B</b> &#x1F331;'),'A & B 🌱');assert.equal(C.clean('&#99999999;'),'');});
const commons={continue:{gsroffset:4,continue:'x'},query:{pages:[{pageid:2,index:2,title:'File:Second.png',imageinfo:[{mime:'image/png',url:'https://example.org/2.png',width:2,height:3,extmetadata:{Artist:{value:'<b>Artist</b>'}}}]},{pageid:1,index:1,title:'File:First.svg',imageinfo:[{mime:'image/svg+xml',thumburl:'https://example.org/1.png',thumbwidth:480,thumbheight:200,url:'https://example.org/1.svg'}]},{pageid:3,index:3,title:'File:Video',imageinfo:[{mime:'video/webm',url:'https://example.org/a.webm'}]}]}};
test('Commons parser preserves relevance order, raster SVG preview, attribution and cursor',()=>{const p=C.commonsPage(commons);assert.equal(p.items.length,2);assert.equal(p.items[0].pageId,1);assert.equal(p.items[1].creator,'Artist');assert.equal(p.next.gsroffset,4);});
test('Commons handles missing results and explicit errors',()=>{assert.deepEqual(C.commonsPage({}).items,[]);assert.throws(()=>C.commonsPage({error:{info:'Rate limit'}}));});
test('Openverse ends at page_count and suppresses mature rows',()=>{const p=C.openversePage({page:2,page_count:2,results:[{id:'a',url:'https://example.org/a.png',title:'A',license:'by',license_version:'4.0'},{id:'b',url:'https://example.org/b.png',mature:true}]});assert.equal(p.items.length,1);assert.equal(p.next,null);assert.equal(p.items[0].license,'by 4.0');assert.equal(new URL(C.openverseURL('sky')).searchParams.get('mature'),'false');});
test('placement fits portrait, landscape, extreme image proportions and all presets',()=>{
 for(const page of [{width:1404,height:1872},{width:1872,height:1404},{width:800,height:1200}])for(const image of [{width:10,height:10000},{width:10000,height:10},{width:1600,height:1200}])for(const size of ['small','medium','large'])for(const pos of ['top','middle','bottom']){
  const r=C.fitRect(page,image,size,pos);assert(r.left>=0 && r.top>=0 && r.right<=page.width+1e-6 && r.bottom<=page.height+1e-6);assert(Math.abs((r.right-r.left)/(r.bottom-r.top)-image.width/image.height)<1e-6);}
 assert.throws(()=>C.fitRect({width:0,height:100},{width:10,height:10}));
});
test('source record retains credit and explicitly describes reduced preview',()=>{const m=JSON.parse(C.metadata({title:'T',creator:'A',provider:'commons',sourceUrl:'https://example.org'}, {width:300,height:200,previewOnly:true}));assert.equal(m.creator,'A');assert.match(m.changes,/lower-resolution/);});
function mock(options={}) {
 const calls=[],state={nums:[1],uuid:'new-picture',path:'/storage/emulated/0/Note/Test.note',page:0};
 const ok=result=>({success:true,result});
 const manager={hasPermission:async()=>options.denied?0:1,requestPermission:async()=>0};
 const comm={getCurrentFilePath:async()=>ok(options.changed?'/Note/Other.note':state.path),getCurrentPageNum:async()=>ok(state.page),createElement:async()=>{calls.push('create');return ok({uuid:state.uuid,type:200});},insertPageElements:async(elements,page,layer)=>{calls.push({elements,page,layer});if(options.fail)return ok(false);if(!options.skip)state.nums=[1,2];return ok(true);},recycleElement:async id=>calls.push('recycle:'+id)};
 const file={getPageSize:async()=>ok({width:1404,height:1872}),getElementNumList:async()=>ok(state.nums.slice()),getElement:async()=>ok({type:200,uuid:state.uuid})};
 return {api:makeNoteAdapter({manager,comm,file,pictureType:200}),calls,state};
}
const target={path:'/storage/emulated/0/Note/Test.note',page:0,width:1404,height:1872},image={path:'/storage/emulated/0/MyStyle/InkSearch/a.png',width:800,height:600};
test('insertion appends one picture, uses explicit main layer, verifies identity and releases cache',async()=>{const m=mock();await m.api.insert(target,image,'medium','middle');assert.equal(m.calls.filter(x=>typeof x==='object').length,1);const call=m.calls.find(x=>typeof x==='object');assert.equal(call.layer,0);assert.equal(call.page,0);assert.equal(call.elements[0].picture.picturePath,image.path);assert.equal(m.calls.at(-1),'recycle:new-picture');});
test('denied permission causes no insertion or allocation',async()=>{const m=mock({denied:true});await assert.rejects(m.api.insert(target,image,'medium','top'),/Permission/);assert.deepEqual(m.calls,[]);});
test('changed destination prevents insertion',async()=>{const m=mock({changed:true});await assert.rejects(m.api.insert(target,image,'small','top'),/changed/);assert.deepEqual(m.calls,[]);});
test('SDK false result is not reported as success and warns against duplicate retry',async()=>{const m=mock({fail:true});await assert.rejects(m.api.insert(target,image,'medium','middle'),e=>e.checkNote===true);assert.equal(m.calls.at(-1),'recycle:new-picture');});
test('silent SDK cache skip is detected by post-write check',async()=>{const m=mock({skip:true});await assert.rejects(m.api.insert(target,image,'medium','middle'),e=>e.checkNote===true && /not confirmed/.test(e.message));});
test('invalid prepared image is rejected without file writes',async()=>{const m=mock();await assert.rejects(m.api.insert(target,{...image,path:'x.svg'},'medium','middle'));assert.deepEqual(m.calls,[]);});
