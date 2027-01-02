'use strict';
// The SDK is injected so these safety paths can be exercised without a tablet.
const {fitRect} = require('./core');
function unwrap(response, name) {
  if (!response || response.success !== true || response.result == null) {
    throw new Error(name+': '+(response && response.error && response.error.message || 'No valid response from Supernote.'));
  }
  return response.result;
}
function makeNoteAdapter({manager,comm,file,pictureType}) {
  async function permission(kind) {
    const p='plugin.permission.'+kind;
    if (typeof manager.hasPermission !== 'function') throw new Error('This firmware does not expose the required plugin permission API.');
    if (await manager.hasPermission(p) === 1) return;
    const answer=await manager.requestPermission(p,'InkSearch needs this permission only for the operation you selected.');
    if (answer !== 1 && answer !== 2) throw new Error('Permission was not granted. Nothing was inserted.');
  }
  async function capture() {
    await permission('FILE:READ');
    const path=unwrap(await comm.getCurrentFilePath(),'Read open note');
    const page=unwrap(await comm.getCurrentPageNum(),'Read page');
    if (typeof path !== 'string' || !/\.note$/i.test(path)) throw new Error('Open a .note file, then launch InkSearch from its toolbar.');
    if (!Number.isInteger(page) || page < 0) throw new Error('Supernote returned an invalid page index.');
    const dim=unwrap(await file.getPageSize(path,page),'Read page dimensions');
    if (!Number.isFinite(dim.width) || !Number.isFinite(dim.height) || dim.width <= 0 || dim.height <= 0) throw new Error('This firmware did not return usable page dimensions.');
    return {path,page,width:dim.width,height:dim.height};
  }
  async function checkTarget(target) {
    const path=unwrap(await comm.getCurrentFilePath(),'Check note');
    const page=unwrap(await comm.getCurrentPageNum(),'Check page');
    if (path !== target.path || page !== target.page) throw new Error('The open note or page changed. Go back and choose Insert again.');
  }
  async function insert(target,image,size,position) {
    if (!image || typeof image.path !== 'string' || !/\.png$/i.test(image.path)) throw new Error('A saved PNG is required before insertion.');
    const rect=fitRect(target,image,size,position);
    await permission('FILE:READ'); await permission('FILE:WRITE');
    await checkTarget(target);
    const before=unwrap(await file.getElementNumList(target.path,target.page),'Read existing page elements');
    if (!Array.isArray(before)) throw new Error('Unable to check page elements. Nothing was inserted.');
    let element=null,verification=null,attempted=false;
    try {
      element=unwrap(await comm.createElement(pictureType),'Create picture');
      if (!element.uuid) throw new Error('Supernote returned an invalid picture handle.');
      element.pageNum=target.page; element.layerNum=0;
      element.picture={picturePath:image.path,rect};
      // Keep the newly-created native cache alive through insertion. Never replace a page.
      await checkTarget(target);
      attempted=true;
      const ok=unwrap(await comm.insertPageElements([element],target.page,0),'Insert picture');
      if (ok !== true) throw new Error('Supernote did not confirm insertion.');
      const after=unwrap(await file.getElementNumList(target.path,target.page),'Verify inserted picture');
      if (!Array.isArray(after)) throw new Error('Could not read the updated page.');
      const added=after.filter(n=>!before.includes(n));
      if (added.length !== 1) throw new Error('The expected new picture was not confirmed.');
      verification=unwrap(await file.getElement(target.path,target.page,added[0]),'Verify picture identity');
      if (verification.type !== pictureType || verification.uuid !== element.uuid) throw new Error('The new picture identity was not confirmed.');
      return true;
    } catch (e) {
      if (attempted) { e.checkNote=true; e.message='Insertion was attempted but could not be verified. Check your note before trying again. '+e.message; }
      throw e;
    } finally {
      const ids=new Set([element && element.uuid,verification && verification.uuid].filter(Boolean));
      for (const id of ids) { try { await comm.recycleElement(id); } catch (_) {} }
    }
  }
  return {permission,capture,insert};
}
module.exports={unwrap,makeNoteAdapter};
