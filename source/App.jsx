import React, {useEffect, useRef, useState} from 'react';
import {View,Text,TextInput,Pressable,Image,StyleSheet,Keyboard,NativeModules,BackHandler,useWindowDimensions} from 'react-native';
import {PluginManager,PluginCommAPI,PluginFileAPI,Element} from 'sn-plugin-lib';
const C=require('./core');
const {makeNoteAdapter}=require('./note');
const IO=NativeModules.InkSearchIO;
const notes=makeNoteAdapter({manager:PluginManager,comm:PluginCommAPI,file:PluginFileAPI,pictureType:Element.TYPE_PICTURE});
const HELP=[
  'InkSearch 0.1.0 — experimental\n\nSearch online images, preview one, then insert it into the open note. Back up important notes and try a disposable note first. This build has not been tested on a physical Nomad.',
  'Page navigation\n\nUse Previous / Next. There is no continuous scrolling, animated spinner, image fade or WebView. Images retain their shading. On short screens, each results page has fewer tiles. The Supernote keyboard and display refresh are controlled by the system.',
  'Image sources\n\nCommons searches Wikimedia Commons. Openverse searches its indexed image collection. Neither is a full Google/Bing browser. Services may be unavailable or rate-limited. Use URL for a public HTTPS image or to find images in the static HTML of a webpage.',
  'Importing\n\nChoose an image → Insert… → check the displayed note and page → choose size and vertical position → Insert into page. Pictures are centered horizontally on the main layer. Move or resize afterward with the note app’s normal picture/lasso tools.',
  'Privacy and permissions\n\nSearch terms go only to the selected provider. Image downloads and webpage scans contact those websites. InkSearch never sends note pages, handwriting or files to a server. Internet access is requested for searches; note access is requested for insertion. No API key or account is required.',
  'Saved files and rights\n\nPNG images and .source.json records are saved in MyStyle/InkSearch. Keep these files; do not delete them while notes may reference them. Images are converted to static PNGs, limited to a 1600-pixel edge. Check source licenses before publishing or redistributing.',
  'Limitations\n\nNo login-protected pages, scripts, paywall bypass, raw SVG download or local-network URLs. Page scans find at most 32 static images. Individual downloads are limited to 12 MB. A failed full-size download may offer a clearly labeled smaller preview instead. Close cancels network work; there is no background service.',
];
function Label({children,style,lines,...props}) {return <Text allowFontScaling={false} numberOfLines={lines} style={[s.text,style]} {...props}>{children}</Text>;}
function Button({children,onPress,disabled=false,selected=false,style}) {
  return <Pressable accessibilityRole="button" accessibilityState={{disabled,selected}} disabled={disabled} onPress={onPress}
    style={[s.button,selected&&s.selected,disabled&&s.disabled,style]}>
    <Label style={[s.buttonText,selected&&s.white]} lines={2}>{children}</Label>
  </Pressable>;
}
function StaticImage({path,style}) {return <Image source={{uri:'file://'+path}} fadeDuration={0} resizeMode="contain" style={style} accessibilityLabel="Selected image"/>;}
export default function App() {
  const {height}=useWindowDimensions(); const slots=height<680?2:4;
  const [screen,setScreen]=useState('search'),[mode,setMode]=useState('search'),[provider,setProvider]=useState('commons');
  const [query,setQuery]=useState(''),[url,setUrl]=useState(''),[status,setStatus]=useState('Search for images. Network access happens only when you request it.');
  const [busy,setBusy]=useState(''),[ready,setReady]=useState(false),[items,setItems]=useState([]),[pageIndex,setPageIndex]=useState(0),[subpage,setSubpage]=useState(0);
  const [selected,setSelected]=useState(null),[target,setTarget]=useState(null),[size,setSize]=useState('medium'),[position,setPosition]=useState('middle');
  const [writeLock,setWriteLock]=useState(false),[attempted,setAttempted]=useState(false),[info,setInfo]=useState({pages:HELP,index:0,back:'search'});
  const [box,setBox]=useState({width:1,height:1});
  const alive=useRef(true),gate=useRef(false),sequence=useRef(0),store=useRef(null),startup=useRef(null),writing=useRef(false);
  useEffect(()=>{
    alive.current=true;
    startup.current=(async()=>{
      if(!IO || typeof IO.image!=='function')throw new Error('The native image module did not load. This plugin package or firmware is incompatible.');
      const directory=await PluginManager.getPluginDirPath();await IO.initialize(directory);
      if(alive.current)setReady(true);
    })();
    startup.current.catch(e=>{if(alive.current)setStatus('Cannot start: '+e.message);});
    return ()=>{alive.current=false;sequence.current++;if(IO)IO.cancelAll().catch(()=>{});};
  },[]);
  useEffect(()=>{setSubpage(0);},[slots]);
  async function close() {
    if(writing.current)return;
    sequence.current++;gate.current=false;setBusy('');Keyboard.dismiss();
    if(IO)await IO.cancelAll().catch(()=>{});
    try {await PluginManager.closePluginView();}catch(e){setStatus('Could not close: '+e.message);}
  }
  useEffect(()=>{
    const sub=BackHandler.addEventListener('hardwareBackPress',()=>{
      if(writing.current)return true;
      if(busy){cancel();return true;}
      if(screen==='info'){setScreen(info.back);return true;}
      if(screen==='place'){setScreen('preview');return true;}
      if(screen==='preview'){setScreen('search');return true;}
      close();return true;
    });return ()=>sub.remove();
  },[screen,busy,info]);
  function guard(ticket) {if(!alive.current || sequence.current!==ticket)throw new Error('Operation cancelled.');}
  async function run(label,work) {
    if(gate.current)return;gate.current=true;const ticket=++sequence.current;setBusy(label);setStatus(label);Keyboard.dismiss();
    try {await startup.current;guard(ticket);await work(ticket);}
    catch(e){if(alive.current && sequence.current===ticket){setStatus(e.message || String(e));if(e.checkNote)setAttempted(true);}}
    finally {if(alive.current && sequence.current===ticket){gate.current=false;setBusy('');writing.current=false;setWriteLock(false);}}
  }
  function cancel() {
    if(writing.current)return;sequence.current++;gate.current=false;setBusy('');setStatus('Cancelled. No automatic retry will run.');
    if(IO)IO.cancelAll().catch(()=>{});
  }
  async function internet() {await notes.permission('INTERNET');}
  async function json(address) {const raw=await IO.fetchText(address);try{return JSON.parse(raw);}catch(_){throw new Error('The image service returned an unreadable response. Try the other source.');}}
  async function hydrate(list,ticket) {
    const loaded=await Promise.all(list.slice(0,4).map(async item=>{
      try{return {...item,thumb:await IO.image(item.thumbUrl || item.imageUrl,360)};}
      catch(e){return {...item,thumb:null,thumbError:e.message};}
    }));guard(ticket);return loaded;
  }
  async function display(index,ticket,previous=false) {
    await internet();guard(ticket);
    const st=store.current;if(!st)throw new Error('Start a search first.');
    if(index>=60)throw new Error('Refine the search to see more relevant results. This session is limited to 60 result pages.');
    let page=st.pages[index];
    if(!page){
      const cursor=index?st.pages[index-1].next:null;
      page=st.provider==='commons'?C.commonsPage(await json(C.commonsURL(st.query,cursor))):C.openversePage(await json(C.openverseURL(st.query,cursor || 1)));
      guard(ticket);st.pages[index]=page;
    }
    const nextItems=await hydrate(page.items,ticket);guard(ticket);
    setItems(nextItems);setPageIndex(index);setSubpage(previous?Math.max(0,Math.ceil(nextItems.length/slots)-1):0);
    const missing=nextItems.filter(i=>!i.thumb).length;
    setStatus(!nextItems.length?'No supported images on this page. Try Next or a different search.':missing?'Some previews could not load. Tap an image to retry, or choose another source.':'Tap an image to preview it. Source and license details are preserved.');
  }
  function startSearch(){run('Searching…',async t=>{
    const q=C.queryText(query);store.current={kind:'search',provider,query:q,pages:[]};setItems([]);setPageIndex(0);setSubpage(0);await display(0,t);
  });}
  function move(direction){
    const localPages=Math.max(1,Math.ceil(items.length/slots));
    if(direction===1 && subpage+1<localPages){setSubpage(subpage+1);return;}
    if(direction===-1 && subpage>0){setSubpage(subpage-1);return;}
    run('Loading page…',t=>display(pageIndex+direction,t,direction===-1));
  }
  function changeMode(next){if(busy)return;setMode(next);setItems([]);store.current=null;setPageIndex(0);setSubpage(0);setStatus(next==='search'?'Search Commons or Openverse.':'Paste a public HTTPS image or webpage URL. No website scripts are run.');}
  function changeProvider(next){setProvider(next);setItems([]);store.current=null;setPageIndex(0);setSubpage(0);}
  function scan(){run('Finding images on this page…',async t=>{
    const address=C.https(url);if(!address)throw new Error('Enter a public HTTPS URL.');await internet();
    const found=await IO.scanPage(address);guard(t);
    if(!found.length)throw new Error('No static images were found. The page may require scripts or a login. Paste a direct image URL instead.');
    const pages=[];for(let i=0;i<found.length;i+=4)pages.push({items:found.slice(i,i+4),next:i+4<found.length?pages.length+1:null});
    store.current={kind:'webpage',provider:'webpage',query:address,pages};await display(0,t);
  });}
  async function select(item,ticket){
    await internet();guard(ticket);let full=item,quality='Prepared image',image;
    try{
      if(item.provider==='commons')full=C.commonsItems(await json(C.commonsDetailURL(item.pageId)))[0] || item;
      image=await IO.image(full.imageUrl,1600);guard(ticket);
    }catch(e){
      guard(ticket);
      if(!item.thumb)throw e;
      // Never silently label a lower-resolution fallback as a full image.
      image={...item.thumb,previewOnly:true};quality='Smaller preview only — full image unavailable';
    }
    setSelected({item:full,image,quality,saved:null});setTarget(null);setAttempted(false);setScreen('preview');
    setStatus(quality+'. '+image.width+' × '+image.height+' pixels.');
  }
  function openItem(item){run('Preparing a static image…',t=>select(item,t));}
  function direct(){run('Opening image…',async t=>{
    const address=C.https(url);if(!address)throw new Error('Enter a public HTTPS image URL.');
    await select({id:address,provider:'url',title:'Image from URL',imageUrl:address,thumbUrl:address,sourceUrl:address,originalUrl:address,license:'Unknown — check source rights'},t);
  });}
  function details(pages,back=screen){setInfo({pages,index:0,back});setScreen('info');}
  function sourceDetails(){
    const item=selected.item;const text=[item.title,'Creator: '+(item.creator||'Not supplied'),'License: '+(item.license||'Check source'),item.licenseUrl||'',item.attribution||'','Source: '+(item.sourceUrl||'Not supplied'),'Image: '+(item.originalUrl||item.imageUrl)].join('\n\n');
    const pages=[];for(let i=0;i<text.length;i+=550)pages.push(text.slice(i,i+550));details(pages);
  }
  async function exportSelected(ticket){
    if(selected.saved)return selected.saved;
    await notes.permission('FILE:WRITE');guard(ticket);
    const saved=await IO.exportImage(selected.image.path,C.metadata(selected.item,selected.image));guard(ticket);
    setSelected(previous=>({...previous,saved}));return saved;
  }
  function saveOnly(){run('Saving image and source record…',async t=>{await exportSelected(t);setStatus('Saved in MyStyle/InkSearch with its source record. Your note was not changed.');});}
  function prepareInsert(){run('Checking the destination note…',async t=>{
    const dest=await notes.capture();guard(t);setTarget(dest);setScreen('place');setStatus('Confirm this note and page before inserting. Existing writing will not be removed.');
  });}
  function insert(){run('Inserting picture…',async t=>{
    const saved=await exportSelected(t);guard(t);writing.current=true;setWriteLock(true);
    try {await notes.insert(target,saved,size,position);guard(t);setAttempted(true);setStatus('Picture inserted and confirmed on page '+(target.page+1)+'. Tap Back to note.');}
    catch(e){if(e.checkNote)setAttempted(true);throw e;}
  });}
  const currentPage=store.current && store.current.pages[pageIndex];
  const canPrevious=pageIndex>0 || subpage>0;
  const canNext=subpage+1<Math.ceil(items.length/slots) || !!(currentPage && currentPage.next!=null);
  let pageW=0,pageH=0,rect=null;
  if(target && selected){const ratio=target.width/target.height;pageW=Math.max(1,Math.min(box.width,box.height*ratio));pageH=pageW/ratio;rect=C.fitRect(target,selected.image,size,position);}
  return <View style={s.root}>
    <View style={s.header}><Label style={s.title} lines={1}>InkSearch</Label><Button disabled={!!busy} onPress={()=>details(HELP)}>Help</Button><Button disabled={writeLock} onPress={close}>Back to note</Button></View>
    {screen==='search' && <>
      <View style={s.row}><Button selected={mode==='search'} disabled={!!busy} onPress={()=>changeMode('search')}>Search images</Button><Button selected={mode==='url'} disabled={!!busy} onPress={()=>changeMode('url')}>Import URL</Button></View>
      {mode==='search'?<>
        <View style={s.row}><Button selected={provider==='commons'} disabled={!!busy} onPress={()=>changeProvider('commons')}>Commons</Button><Button selected={provider==='openverse'} disabled={!!busy} onPress={()=>changeProvider('openverse')}>Openverse</Button></View>
        <View style={s.row}><TextInput style={s.input} value={query} onChangeText={setQuery} placeholder="Search for an image…" placeholderTextColor="#000" maxLength={200} autoCorrect={false} spellCheck={false} autoCapitalize="none" returnKeyType="search" onSubmitEditing={startSearch} editable={!busy} selectionColor="#000" disableFullscreenUI/><Button onPress={startSearch} disabled={!!busy || !ready}>Search</Button></View>
      </>:<>
        <TextInput style={[s.input,{flex:0}]} value={url} onChangeText={setUrl} placeholder="https://…" placeholderTextColor="#000" autoCorrect={false} spellCheck={false} autoCapitalize="none" maxLength={8192} editable={!busy} keyboardType="url" selectionColor="#000" disableFullscreenUI/>
        <View style={s.row}><Button disabled={!!busy || !ready} onPress={direct}>Open image URL</Button><Button disabled={!!busy || !ready} onPress={scan}>Find images on page</Button></View>
      </>}
      <View style={s.gallery}>
        {!items.length?<View style={s.empty}><Label style={s.intro}>Images for your notes</Label><Label style={s.center}>Search, choose an image, then insert it into the open note. No continuous scrolling.</Label></View>:
          [0,1].slice(0,slots===2?1:2).map(row=><View style={s.tileRow} key={row}>{items.slice(subpage*slots+row*2,subpage*slots+row*2+2).map(item=><Pressable key={item.id} style={s.tile} disabled={!!busy} onPress={()=>openItem(item)} accessibilityRole="button" accessibilityLabel={'Preview '+item.title}>
            <View style={s.tileImage}>{item.thumb?<StaticImage path={item.thumb.path} style={s.image}/>:<Label style={s.center} lines={3}>Preview unavailable. Tap to retry.</Label>}</View>
            <Label style={s.tileTitle} lines={2}>{item.title}</Label><Label style={s.small} lines={1}>{item.license}</Label>
          </Pressable>)}</View>)}
      </View>
      <View style={s.row}><Button disabled={!!busy || !canPrevious} onPress={()=>move(-1)}>Previous</Button><Label style={s.pageCounter}>Page {pageIndex+1}{slots===2?' · '+(subpage+1):''}</Label><Button disabled={!!busy || !canNext} onPress={()=>move(1)}>Next</Button></View>
    </>}
    {screen==='preview' && selected && <>
      <View style={s.row}><Button disabled={!!busy} onPress={()=>setScreen('search')}>Results</Button><Button disabled={!!busy} onPress={sourceDetails}>Source / license</Button></View>
      <Label style={s.intro} lines={2}>{selected.item.title}</Label>
      <View style={s.bigImage}><StaticImage path={selected.image.path} style={s.image}/></View>
      <Label style={s.small} lines={2}>{selected.quality} · {selected.image.width} × {selected.image.height} px</Label>
      <Label lines={2}>{selected.item.license || 'Unknown license'}{selected.item.creator?' · '+selected.item.creator:''}</Label>
      <View style={s.row}><Button disabled={!!busy || !!selected.saved} onPress={saveOnly}>{selected.saved?'PNG saved':'Save PNG only'}</Button><Button disabled={!!busy || attempted} onPress={prepareInsert}>Insert…</Button></View>
    </>}
    {screen==='place' && selected && target && <>
      <View style={s.row}><Button disabled={!!busy} onPress={()=>setScreen('preview')}>Preview</Button><Label style={s.destination} lines={2}>{target.path.split('/').pop()} · page {target.page+1}</Label></View>
      <View style={s.placement} onLayout={e=>setBox(e.nativeEvent.layout)}><View style={[s.paper,{width:pageW,height:pageH}]}>
        <StaticImage path={selected.image.path} style={{position:'absolute',left:rect.left/target.width*pageW,top:rect.top/target.height*pageH,width:(rect.right-rect.left)/target.width*pageW,height:(rect.bottom-rect.top)/target.height*pageH}}/>
      </View></View>
      <Label style={s.small}>Placement preview, not a scan of your existing note.</Label>
      <View style={s.row}>{['small','medium','large'].map(v=><Button key={v} style={s.flexButton} selected={size===v} disabled={!!busy || attempted} onPress={()=>setSize(v)}>{v[0].toUpperCase()+v.slice(1)}</Button>)}</View>
      <View style={s.row}>{['top','middle','bottom'].map(v=><Button key={v} style={s.flexButton} selected={position===v} disabled={!!busy || attempted} onPress={()=>setPosition(v)}>{v[0].toUpperCase()+v.slice(1)}</Button>)}</View>
      <Button selected={!attempted} disabled={!!busy || attempted} onPress={insert}>{attempted?'Check your note — no automatic retry':'Insert into page '+(target.page+1)}</Button>
    </>}
    {screen==='info' && <>
      <Button onPress={()=>setScreen(info.back)}>Back</Button>
      <View style={s.info}><Label selectable style={s.infoText}>{info.pages[info.index]}</Label></View>
      <View style={s.row}><Button disabled={info.index===0} onPress={()=>setInfo(p=>({...p,index:p.index-1}))}>Previous</Button><Label style={s.pageCounter}>{info.index+1} / {info.pages.length}</Label><Button disabled={info.index+1>=info.pages.length} onPress={()=>setInfo(p=>({...p,index:p.index+1}))}>Next</Button></View>
    </>}
    <View style={s.status}><Label style={s.statusText} lines={2}>{status}</Label>{busy && !writeLock?<Button onPress={cancel}>Cancel</Button>:<Button disabled={!!busy} onPress={()=>{const chunks=[];for(let i=0;i<status.length;i+=500)chunks.push(status.slice(i,i+500));details(chunks.length?chunks:['Ready.']);}}>Details</Button>}</View>
  </View>;
}
const s=StyleSheet.create({
  root:{flex:1,padding:16,backgroundColor:'#fff'},text:{color:'#000',fontSize:20,lineHeight:27},white:{color:'#fff'},
  header:{flexDirection:'row',alignItems:'center',gap:8,paddingBottom:10,borderBottomWidth:3,borderColor:'#000',marginBottom:8},title:{fontSize:29,lineHeight:36,fontWeight:'bold',flex:1},
  row:{flexDirection:'row',alignItems:'center',gap:8,marginVertical:5},button:{minHeight:48,borderWidth:2,borderColor:'#000',backgroundColor:'#fff',paddingHorizontal:12,paddingVertical:8,justifyContent:'center',alignItems:'center'},
  buttonText:{fontSize:18,lineHeight:23,fontWeight:'600',textAlign:'center'},selected:{backgroundColor:'#000'},disabled:{borderStyle:'dashed'},flexButton:{flex:1},
  input:{flex:1,minHeight:52,borderWidth:2,borderColor:'#000',padding:10,fontSize:21,color:'#000',backgroundColor:'#fff'},
  gallery:{flex:1,minHeight:0,marginVertical:8},tileRow:{flex:1,minHeight:0,flexDirection:'row',gap:10,marginBottom:10},tile:{flex:1,minHeight:0,borderWidth:2,borderColor:'#000',padding:8,backgroundColor:'#fff'},
  tileImage:{flex:1,minHeight:0,justifyContent:'center',alignItems:'center'},image:{width:'100%',height:'100%'},tileTitle:{fontSize:18,lineHeight:22,marginTop:5,fontWeight:'600'},small:{fontSize:16,lineHeight:21},
  empty:{flex:1,justifyContent:'center',alignItems:'center',padding:20},intro:{fontSize:23,lineHeight:30,fontWeight:'600',marginVertical:8},center:{textAlign:'center'},pageCounter:{flex:1,textAlign:'center'},
  bigImage:{flex:1,minHeight:0,marginVertical:12,borderWidth:2,borderColor:'#000',padding:8},destination:{flex:1,fontWeight:'600'},placement:{flex:1,minHeight:0,justifyContent:'center',alignItems:'center',marginVertical:8},paper:{borderWidth:2,borderColor:'#000',backgroundColor:'#fff'},
  info:{flex:1,minHeight:0,justifyContent:'center',paddingVertical:10},infoText:{fontSize:21,lineHeight:30},
  status:{flexDirection:'row',gap:8,alignItems:'center',borderTopWidth:2,borderColor:'#000',paddingTop:10,marginTop:6},statusText:{flex:1,fontSize:17,lineHeight:23},
});
