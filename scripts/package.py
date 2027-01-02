#!/usr/bin/env python3
"""Fail closed if the template skipped native compilation; retain exact source."""
import hashlib,io,json,os,pathlib,shutil,zipfile
root=pathlib.Path(__file__).resolve().parent.parent;device=root/'device';dist=root/'dist';dist.mkdir(exist_ok=True)
plugin=device/'build/outputs/InkSearch.snplg'
if not plugin.is_file():raise SystemExit('No plugin produced.')
with zipfile.ZipFile(plugin) as z:
    assert z.testzip() is None
    config=json.loads(z.read('PluginConfig.json'))
    assert config['name']=='InkSearch' and config['pluginKey']=='InkSearch'
    assert config.get('nativeCodePackage')=='/app.npk', 'Native build was skipped or failed.'
    assert 'com.inksearch.InkSearchPackage' in config.get('reactPackages',[])
    assert len(z.read('InkSearch.bundle'))>10000
    assert z.read(config['iconPath'].lstrip('/')).startswith(b'\x89PNG')
    assert sorted(config['uses-permissions'])==sorted(['plugin.permission.INTERNET','plugin.permission.FILE:READ','plugin.permission.FILE:WRITE'])
    assert not any(p.lower().endswith(('.ttf','.otf','.woff','.woff2')) for p in z.namelist())
    with zipfile.ZipFile(io.BytesIO(z.read('app.npk'))) as native:
        assert native.testzip() is None
        dex=b''.join(native.read(p) for p in native.namelist() if p.endswith('.dex'))
        for marker in [b'Lcom/inksearch/InkSearchModule;',b'Lcom/inksearch/InkSearchPackage;',b'InkSearchIO']:
            assert marker in dex, 'Native image implementation missing: '+str(marker)
        assert 'AndroidManifest.xml' in native.namelist()
        assert not any(p.lower().endswith(('.ttf','.otf','.woff','.woff2')) for p in native.namelist())
output=dist/'InkSearch-0.1.0-experimental.snplg';shutil.copy2(plugin,output)
excluded={'node_modules','build','.gradle','.git','ios','.idea'}
with zipfile.ZipFile(dist/'InkSearch-0.1.0-source.zip','w',zipfile.ZIP_DEFLATED) as z:
    for p in device.rglob('*'):
        rel=p.relative_to(device)
        if p.is_file() and not any(part in excluded for part in rel.parts) and p.suffix.lower() not in {'.ttf','.otf','.woff','.woff2'} and p.name!='local.properties':
            z.write(p,'InkSearch/'+str(rel))
    for folder in ['tests','scripts','source']:
        for p in (root/folder).rglob('*'):
            if p.is_file(): z.write(p,'InkSearch/build-recipe/'+str(p.relative_to(root)))
    for name in ['LICENSE','README.md']:z.write(root/name,'InkSearch/build-recipe/'+name)
    # Retain library licenses without shipping third-party font files.
    for p in (device/'node_modules').rglob('LICENSE*'):
        if p.is_file() and p.stat().st_size<100000:
            z.write(p,'InkSearch/third-party-notices/'+str(p.relative_to(device/'node_modules')))
    for name in ['LICENSE','LICENSE.txt','LICENSE.md']:
        p=device/'node_modules/sn-plugin-lib'/name
        if p.is_file():shutil.copy2(p,dist/('LICENSE-Supernote-'+name))
manifest={'name':'InkSearch','version':'0.1.0','status':'experimental; not tested on a physical Nomad',
 'commit':os.environ.get('GITHUB_SHA','local'),'run_id':os.environ.get('GITHUB_RUN_ID','local'),
 'react_native':'0.79.2','react':'19.0.0','sn_plugin_lib':'0.2.5','template':'1.0.13',
 'native_module_present':True,'host_tests':'See logs/host-tests.log','hardware_tests':False,
 'plugin_sha256':hashlib.sha256(output.read_bytes()).hexdigest(),'plugin_bytes':output.stat().st_size,
 'plugin_entries':config,'prepared_sources':{}}
for p in device.rglob('*'):
    rel=p.relative_to(device)
    if p.is_file() and not any(part in excluded for part in rel.parts) and p.name!='local.properties':
        manifest['prepared_sources'][str(rel)]=hashlib.sha256(p.read_bytes()).hexdigest()
(dist/'BUILD-MANIFEST.json').write_text(json.dumps(manifest,indent=2)+'\n')
print('Verified plugin ZIP, native DEX classes, registration, icon, permissions, source package and absence of font files.')
print(output.name,output.stat().st_size,manifest['plugin_sha256'])
