#!/usr/bin/env python3
"""Reconstruct a plugin project from the pinned, unmodified official template.
All app-specific edits are explicit here. The final prepared source is packaged.
"""
import json, pathlib, shutil, struct, sys, zlib
root=pathlib.Path(__file__).resolve().parent.parent
template=pathlib.Path(sys.argv[1]); dest=pathlib.Path(sys.argv[2])
if dest.exists(): raise SystemExit('Refusing to overwrite an existing build directory.')
shutil.copytree(template,dest)
for n in ['App.tsx','README.md']:
    (dest/n).unlink(missing_ok=True)
for p in (root/'source').iterdir():
    if p.is_file(): shutil.copy2(p,dest/p.name)
shutil.copytree(root/'source/native',dest/'android/app/src/main/java/com/inksearch')
pkg=json.loads((dest/'package.json').read_text());pkg.update(name='InkSearch',version='0.1.0',description='Paged image search and note import for Supernote')
pkg['dependencies']['sn-plugin-lib']='0.2.5'
(dest/'package.json').write_text(json.dumps(pkg,indent=2)+'\n')
(dest/'app.json').write_text(json.dumps({'name':'InkSearch','displayName':'InkSearch'},indent=2)+'\n')
app=dest/'android/app/src/main/java/com/helloworld/MainApplication.kt'
s=app.read_text().replace('import android.app.Application','import android.app.Application\nimport com.inksearch.InkSearchPackage')
s=s.replace('// add(MyReactNativePackage())','add(InkSearchPackage())');app.write_text(s)
activity=dest/'android/app/src/main/java/com/helloworld/MainActivity.kt'
activity.write_text(activity.read_text().replace('"HelloWorld"','"InkSearch"'))
gradle=dest/'android/gradle.properties';s=gradle.read_text()
s=s.replace('reactNativeArchitectures=armeabi-v7a,arm64-v8a,x86,x86_64','reactNativeArchitectures=arm64-v8a')
gradle.write_text(s+'\norg.gradle.workers.max=2\n')
# Enforce bounded cache growth without deleting another task's in-progress file.
native=dest/'android/app/src/main/java/com/inksearch/InkSearchModule.java'
s=native.read_text().replace('(n.endsWith(".png") || n.endsWith(".tmp"))','n.endsWith(".png")')
s=s.replace('return info(out);','trimCache(); return info(out);')
s=s.replace('URL url=publicURL(input);','long deadline=android.os.SystemClock.elapsedRealtime()+60000L;\n    URL url=publicURL(input);')
s=s.replace('check(ticket);if(out.size()+n>limit)', 'check(ticket);if(android.os.SystemClock.elapsedRealtime()>deadline)throw new IOException("Request timed out.");if(out.size()+n>limit)')
native.write_text(s)
# Keep explanatory pages short enough for smaller plugin windows. This is still
# fixed pagination, not a hidden scrolling view.
appjs=dest/'App.jsx';s=appjs.read_text()
s=s.replace("function details(pages,back=screen){setInfo({pages,index:0,back});setScreen('info');}",
"function details(pages,back=screen){const limit=height<680?220:420;const sliced=[];for(const page of pages){for(let i=0;i<page.length;i+=limit)sliced.push(page.slice(i,i+limit));}setInfo({pages:sliced.length?sliced:['Ready.'],index:0,back:back==='info'?info.back:back});setScreen('info');}")
appjs.write_text(s)
# A small original monochrome icon; no font or third-party image assets.
size=96;raw=bytearray()
for y in range(size):
    raw.append(0)
    for x in range(size):
        d=((x-38)**2+(y-38)**2)**0.5
        ring=24<=d<=30
        handle=(58<=x<=84 and abs(y-x)<5)
        raw.extend((0,0,0,255) if ring or handle else (255,255,255,255))
def chunk(kind,data): return struct.pack('!I',len(data))+kind+data+struct.pack('!I',zlib.crc32(kind+data)&0xffffffff)
png=b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('!IIBBBBB',size,size,8,6,0,0,0))+chunk(b'IDAT',zlib.compress(raw))+chunk(b'IEND',b'')
(dest/'assets').mkdir(exist_ok=True);(dest/'assets/inksearch.png').write_bytes(png)
shutil.copy2(root/'README.md',dest/'README.md');shutil.copy2(root/'LICENSE',dest/'LICENSE')
print('Prepared InkSearch from template 1.0.13, SDK 0.2.5, RN 0.79.2. No device validation implied.')
