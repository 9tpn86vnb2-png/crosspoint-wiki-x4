#!/usr/bin/env python3
"""One small public request per provider; results are evidence, not device tests."""
import datetime,json,pathlib,urllib.request,urllib.parse
out=[]
urls={
'commons':'https://commons.wikimedia.org/w/api.php?'+urllib.parse.urlencode({'action':'query','format':'json','formatversion':2,'generator':'search','gsrnamespace':6,'gsrsearch':'tree','gsrlimit':1,'prop':'imageinfo','iiprop':'url','iiurlwidth':320}),
'openverse':'https://api.openverse.org/v1/images/?q=tree&page_size=1&mature=false'}
for name,url in urls.items():
    r={'provider':name,'url':url,'time_utc':datetime.datetime.now(datetime.timezone.utc).isoformat()}
    try:
        request=urllib.request.Request(url,headers={'User-Agent':'InkSearch/0.1 (Supernote plugin build smoke test)'})
        with urllib.request.urlopen(request,timeout=20) as response:
            data=json.loads(response.read(2*1024*1024));r['status']=response.status
            r['results_present']=bool(data.get('query',{}).get('pages')) if name=='commons' else bool(data.get('results'))
            r['api_error']=data.get('error')
    except Exception as e:r['error']=str(e)
    out.append(r)
pathlib.Path('logs').mkdir(exist_ok=True);pathlib.Path('logs/network-smoke.json').write_text(json.dumps(out,indent=2)+'\n')
print(json.dumps(out,indent=2))
