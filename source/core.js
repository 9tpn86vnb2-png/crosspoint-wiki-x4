'use strict';
// Pure functions shared by the device UI and host tests. No network or note I/O.
const PAGE_SIZE = 4;
const enc = encodeURIComponent;
function clean(value, limit = 500) {
  const named = {amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' '};
  return String(value == null ? '' : value).slice(0, 20000)
    .replace(/<[^>]*>/g, ' ').replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (m, n) => {
      if (n[0] !== '#') return named[n.toLowerCase()] || m;
      const cp = n[1].toLowerCase() === 'x' ? parseInt(n.slice(2),16) : parseInt(n.slice(1),10);
      return cp > 0 && cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff) ? String.fromCodePoint(cp) : '';
    }).replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g,'').replace(/\s+/g,' ').trim().slice(0,limit);
}
function https(value) {
  const s = String(value || '').trim();
  // Native code performs authoritative URI, DNS and redirect checks.
  return /^https:\/\/[^\s/@?#]+(?::\d+)?(?:[/?#]|$)/i.test(s) && !/[\u0000-\u0020\\]/.test(s) ? s : '';
}
function queryString(obj) { return Object.keys(obj).map(k => enc(k)+'='+enc(String(obj[k]))).join('&'); }
function queryText(text) {
  const q = String(text || '').trim();
  if (!q) throw new Error('Enter an image search first.');
  if (q.length > 200) throw new Error('Use a search of 200 characters or fewer.');
  return q;
}
function commonsURL(text, cursor) {
  const p = {action:'query',format:'json',formatversion:2,generator:'search',gsrnamespace:6,
    gsrsearch:queryText(text),gsrlimit:PAGE_SIZE,prop:'imageinfo',iiprop:'url|size|mime|extmetadata',
    iiurlwidth:480,iiextmetadatalanguage:'en',origin:'*'};
  if (cursor && Number.isInteger(cursor.gsroffset) && cursor.gsroffset >= 0) p.gsroffset = cursor.gsroffset;
  if (cursor && typeof cursor.continue === 'string') p.continue = cursor.continue.slice(0,100);
  return 'https://commons.wikimedia.org/w/api.php?' + queryString(p);
}
function commonsDetailURL(pageId) {
  if (!Number.isInteger(pageId) || pageId < 1) throw new Error('Invalid Commons image identifier.');
  return 'https://commons.wikimedia.org/w/api.php?' + queryString({action:'query',format:'json',formatversion:2,
    pageids:pageId,prop:'imageinfo',iiprop:'url|size|mime|extmetadata',iiurlwidth:1600,iiextmetadatalanguage:'en',origin:'*'});
}
function commonsItems(data) {
  if (data.error) throw new Error(clean(data.error.info || 'Commons rejected this search.'));
  const pages = data.query && data.query.pages;
  if (!Array.isArray(pages)) return [];
  return pages.slice().sort((a,b)=>(a.index||0)-(b.index||0)).map(p => {
    const i = p.imageinfo && p.imageinfo[0];
    if (!i || !/^image\//.test(i.mime || '')) return null;
    const meta = i.extmetadata || {}; const m = k => clean(meta[k] && meta[k].value);
    const u = https(i.thumburl) || (/^image\/(png|jpeg|webp|gif)$/.test(i.mime) ? https(i.url) : '');
    if (!u) return null;
    return {id:'commons:'+p.pageid,pageId:p.pageid,provider:'commons',title:clean(p.title).replace(/^File:/,''),
      imageUrl:u,thumbUrl:u,sourceUrl:https(i.descriptionurl),originalUrl:https(i.url),
      creator:m('Artist'),license:m('LicenseShortName') || 'Check source license',licenseUrl:https(m('LicenseUrl')),
      attribution:m('Credit'),width:i.thumbwidth || i.width,height:i.thumbheight || i.height};
  }).filter(Boolean);
}
function commonsPage(data) {
  return {items:commonsItems(data),next:data.continue && Number.isInteger(data.continue.gsroffset) ?
    {gsroffset:data.continue.gsroffset,continue:data.continue.continue || ''} : null};
}
function openverseURL(text, page = 1) {
  if (!Number.isInteger(page) || page < 1) throw new Error('Invalid search page.');
  return 'https://api.openverse.org/v1/images/?' + queryString({q:queryText(text),page,page_size:PAGE_SIZE,mature:false});
}
function openversePage(data) {
  if (!Array.isArray(data.results)) throw new Error(clean(data.detail || 'Openverse returned an unexpected response.'));
  const items = data.results.filter(i => !i.mature).map(i => {
    const thumb = https(i.thumbnail); const original = https(i.url);
    if (!thumb && !original) return null;
    return {id:'openverse:'+i.id,provider:'openverse',title:clean(i.title || 'Untitled image'),
      imageUrl:original || thumb,thumbUrl:thumb || original,sourceUrl:https(i.foreign_landing_url) || 'https://openverse.org/image/'+enc(i.id),
      originalUrl:original,creator:clean(i.creator),license:clean([i.license,i.license_version].filter(Boolean).join(' ')),
      licenseUrl:https(i.license_url),attribution:clean(i.attribution,2000),width:i.width,height:i.height};
  }).filter(Boolean);
  return {items,next:Number.isInteger(data.page) && data.page < data.page_count ? data.page+1 : null};
}
function fitRect(page, image, size = 'medium', position = 'middle') {
  for (const v of [page.width,page.height,image.width,image.height]) if (!Number.isFinite(v) || v <= 0) throw new Error('Invalid page or image dimensions.');
  const fraction = {small:0.38,medium:0.64,large:0.90}[size];
  if (!fraction || !['top','middle','bottom'].includes(position)) throw new Error('Invalid placement.');
  const margin = Math.min(page.width,page.height)*0.05;
  const maxW = Math.min(page.width*fraction,page.width-2*margin), maxH=page.height-2*margin;
  const scale = Math.min(maxW/image.width,maxH/image.height);
  const w=image.width*scale,h=image.height*scale,left=(page.width-w)/2;
  const top=position==='top'?margin:position==='bottom'?page.height-margin-h:(page.height-h)/2;
  return {left,top,right:left+w,bottom:top+h};
}
function metadata(item, image) {
  return JSON.stringify({format:'InkSearch source record v1',title:item.title,creator:item.creator || '',
    sourceUrl:item.sourceUrl || '',originalUrl:item.originalUrl || item.imageUrl || '',license:item.license || 'Unknown; check source',
    licenseUrl:item.licenseUrl || '',attribution:item.attribution || '',provider:item.provider,
    savedAt:new Date().toISOString(),width:image.width,height:image.height,
    changes:'Converted to a static PNG; transparency flattened onto white; reduced to fit a 1600-pixel edge when needed. '+(image.previewOnly?'Only the lower-resolution search preview was available.':''),
    notice:'Source metadata is not a guarantee of permission. Check the source and license before reuse or redistribution.'},null,2);
}
module.exports={PAGE_SIZE,clean,https,queryText,commonsURL,commonsDetailURL,commonsItems,commonsPage,openverseURL,openversePage,fitRect,metadata};
