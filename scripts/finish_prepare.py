#!/usr/bin/env python3
"""Permission review fixes applied to the prepared sources before compilation.
The host distinguishes READ, WRITE and DELETE. Do not ask for DELETE merely to
clean up a failed export. New exports use unique paths and partial failures are
reported; no previous import or note is removed.
"""
import pathlib
root=pathlib.Path(__file__).resolve().parent.parent
a=root/'device/App.jsx';text=a.read_text()
old="await notes.permission('FILE:WRITE');guard(ticket);"
assert old in text
text=text.replace(old,"await notes.permission('FILE:READ');await notes.permission('FILE:WRITE');guard(ticket);")
text=text.replace('File-read access','File-read access')
a.write_text(text)
n=root/'device/android/app/src/main/java/com/inksearch/InkSearchModule.java'
text=n.read_text();start=text.index('  @ReactMethod public void exportImage(')
text=text[:start]+'''  @ReactMethod public void exportImage(String path,String sourceJson,Promise p) {task(p,t->{
    File src=new File(path).getCanonicalFile();
    if(!src.getPath().startsWith(cacheDir().getCanonicalPath()+File.separator) || !src.getName().endsWith(".png") || !src.isFile())throw new IOException("Only prepared InkSearch images can be saved.");
    if(src.length()>16L*1024*1024)throw new IOException("Prepared image is too large.");
    if(sourceJson==null || sourceJson.length()>32768)throw new IOException("Invalid source record.");
    JSONObject record=new JSONObject(sourceJson);
    if(!exports.exists() && !exports.mkdirs())throw new IOException("Cannot create MyStyle/InkSearch. Check file permissions and free storage.");
    String name="InkSearch-"+System.currentTimeMillis()+"-"+UUID.randomUUID().toString();
    File png=new File(exports,name+".png"),json=new File(exports,name+".source.json");
    if(png.exists() || json.exists())throw new IOException("Save-name collision. Try again.");
    record.put("savedImage",png.getName());
    // Both files are brand-new. A failed save never becomes a note element.
    // Do not delete or rename shared-storage files: that would require a
    // broader FILE:DELETE permission. Incomplete new files may remain.
    try {
      check(t);
      try(FileOutputStream out=new FileOutputStream(json)){out.write(record.toString(2).getBytes(StandardCharsets.UTF_8));out.getFD().sync();}
      try(InputStream in=new FileInputStream(src);FileOutputStream out=new FileOutputStream(png)){
        byte[] b=new byte[16384];int count;
        while((count=in.read(b))!=-1){check(t);out.write(b,0,count);}
        out.getFD().sync();
      }
      check(t);return info(png);
    } catch(Exception e) {
      throw new IOException("Save did not complete. Your note was not changed. An incomplete new file may remain in MyStyle/InkSearch. "+e.getMessage(),e);
    }
  });}
}
'''
n.write_text(text)
assert '.delete()' not in text[text.index('  @ReactMethod public void exportImage('):]
readme=root/'device/README.md'
r=readme.read_text().replace('File-read access is used to locate and verify the chosen open page.','File-read access is used to verify saved PNGs and to locate and verify the chosen open page.')
r+='\nA cancelled or failed save may leave an incomplete, uniquely named new PNG/source record in MyStyle/InkSearch. It is not inserted into your note. The plugin does not request shared-file deletion permission. Remove failed exports manually when appropriate.\n'
readme.write_text(r)
print('Verified export READ+WRITE requests; no shared-file deletion/rename; new-file-only writes.')
