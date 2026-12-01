"""Controlled PRE widget snapshots, publication and verification. No credentials on disk/output."""
import concurrent.futures, datetime, hashlib, json, sys, urllib.parse, urllib.request, xml.etree.ElementTree as ET
from pathlib import Path
from azure.cli.core._profile import Profile
ROOT=Path(__file__).resolve().parent.parent
RID='/subscriptions/1b2f2b67-bfca-4ccc-87ee-f887cf98d217/resourceGroups/rg-apimgmt/providers/Microsoft.ApiManagement/service/apim-cmn-pre'
WIDGETS=['cw-apislist','cw-apisperapp','cw-prodbygroups','cw-api-documentation','cw-api-documentation-swagger']
action,widget=sys.argv[1:3]
assert widget in WIDGETS and action in ['prepare','verify','publish','status','revisions','inventory']
OUT=ROOT/'artifacts/apim-data-api-recovery-2026-11-30'/widget
OUT.mkdir(parents=True,exist_ok=True)
def save(name,value): (OUT/name).write_text(json.dumps(value,indent=2),encoding='utf-8')
def sha(b): return hashlib.sha256(b).hexdigest()
def canonical(v): return json.dumps(v,ensure_ascii=False,sort_keys=True,separators=(',',':')).encode()
try:
 if action=='prepare' and (OUT/'before.json').exists(): raise RuntimeError('existing backup must not be replaced')
 raw,_,_=Profile().get_raw_token(resource='https://management.azure.com/'); token=raw[1]
 def arm(path,method='GET',body=None):
  url=path if urllib.parse.urlsplit(path).scheme else 'https://management.azure.com'+RID+path+('?api-version=2024-05-01' if '?' not in path else '')
  p=urllib.parse.urlsplit(url)
  if p.scheme!='https' or p.hostname!='management.azure.com' or p.port not in [None,443] or not(p.path.lower()==RID.lower() or p.path.lower().startswith(RID.lower()+'/')): raise RuntimeError('unsafe ARM target')
  req=urllib.request.Request(url,method=method,headers={'Authorization':'Bearer '+token,'Content-Type':'application/json'},data=canonical(body) if body else None)
  with urllib.request.urlopen(req,timeout=60) as r: return json.load(r)
 def collection(path):
  items=[]
  while path:
   body=arm(path); items+=body.get('value',[]); path=body.get('nextLink')
  return items
 if arm('')['id'].lower()!=RID.lower(): raise RuntimeError('target mismatch')
 if action=='revisions':
  revisions=collection('/portalRevisions')
  recent=sorted(revisions,key=lambda r:r['properties'].get('createdDateTime',''),reverse=True)[:6]
  pending=[r for r in revisions if r['properties'].get('status') in ['pending','publishing']]
  print(json.dumps({'pending':[{'name':r['name'],'status':r['properties'].get('status')} for r in pending],'recent':[{'name':r['name'],'properties':r['properties']} for r in recent]}))
 elif action in ['publish','status']:
  if action=='publish':
   unfinished=[r for r in collection('/portalRevisions') if r['properties'].get('status') in ['pending','publishing']]
   if unfinished: raise RuntimeError('another publication is still pending')
   previous=json.loads((OUT/'before.json').read_text())
   verified=json.loads((OUT/'after.json').read_text())
   if verified['unrelatedChanges'] or not verified['manifestMatches'] or not verified['configPreserved']: raise RuntimeError('deployment not verified')
   differences=[]
   available={item['name'] for item in collection('/contentTypes')}
   if available!=set(previous['editorial']): differences.append('contentTypes')
   for kind,expected in previous['editorial'].items():
    actual=sha(canonical(sorted(collection('/contentTypes/'+kind+'/contentItems'),key=lambda x:x['id'])))
    if actual!=expected: differences.append(kind)
   if sha(canonical(arm('/portalconfigs/default')['properties']))!=previous['portalConfig']: differences.append('portalConfig')
   if differences: save('editorial-blocker.json',differences); raise RuntimeError('unrelated editorial changes')
   if '--group' in sys.argv:
    final=json.loads((OUT/'after.json').read_text())
    actual={e['name']:e for e in final['blobs']}
    initial=json.loads((OUT.parent/'cw-apislist/before.json').read_text())
    old={e['name']:e for e in initial['blobs']}
    def allowed(name): return any(name.startswith('custom-widgets/data/'+w+'/') or name=='custom-widgets/configs/'+w+'/config.msapim.json' for w in WIDGETS)
    unrelated=[n for n in set(old)|set(actual) if not allowed(n) and old.get(n)!=actual.get(n)]
    counts={}
    for w in WIDGETS:
     directory=OUT.parent/w
     manifest=json.loads((directory/'build-manifest.json').read_text())
     expected={'custom-widgets/data/'+w+'/'+e['file']:e['sha256'] for e in manifest}
     deployed={n:e['sha256'] for n,e in actual.items() if n.startswith('custom-widgets/data/'+w+'/')}
     if expected!=deployed: raise RuntimeError('group artifact mismatch')
     if not json.loads((directory/'after.json').read_text())['configPreserved']: raise RuntimeError('group configuration mismatch')
     counts[w]=len(manifest)
    save('consolidation-check.json',{'artifacts':counts,'unrelatedChanges':unrelated,'editorialChanges':differences})
    if unrelated: raise RuntimeError('unrelated widget changes')
   revision=datetime.datetime.now(datetime.timezone.utc).strftime('%Y%m%d%H%M%S%f')[:17]
   description='Five custom widgets: shared Data API recovery' if '--group' in sys.argv else widget+': Data API recovery'
   result=arm('/portalRevisions/'+revision,'PUT',{'properties':{'description':description,'isCurrent':True}})
   save('publication.json',{'revision':revision,'properties':result.get('properties',{})})
  else:
   revision=json.loads((OUT/'publication.json').read_text())['revision']
   result=arm('/portalRevisions/'+revision)
   save('publication.json',{'revision':revision,'properties':result.get('properties',{})})
  print(json.dumps({'revision':revision,'properties':result.get('properties',{})}))
 else:
  sas=arm('/portalSettings/mediaContent/listSecrets','POST')['containerSasUrl']
  p=urllib.parse.urlsplit(sas)
  if p.scheme!='https' or p.hostname!='apimstflkwlrashqv0fot0qu.blob.core.windows.net' or p.path!='/content': raise RuntimeError('storage target mismatch')
  base=sas.split('?',1)[0]; query=p.query
  def blob(name):
   with urllib.request.urlopen(base+'/'+urllib.parse.quote(name,safe='/')+'?'+query,timeout=60) as r: return r.read()
  names=[]; marker=''
  while True:
   url=base+'?'+query+'&'+urllib.parse.urlencode({'restype':'container','comp':'list','prefix':'custom-widgets/','marker':marker})
   with urllib.request.urlopen(url,timeout=60) as r: doc=ET.fromstring(r.read())
   names += [e.findtext('Name') for e in doc.findall('./Blobs/Blob')]
   marker=doc.findtext('NextMarker')
   if not marker: break
  prefix='custom-widgets/data/'+widget+'/'
  config='custom-widgets/configs/'+widget+'/config.msapim.json'
  def inspect(name):
   data=blob(name)
   if action=='prepare' and (name.startswith(prefix) or name==config):
    local=OUT/'original'/name; local.parent.mkdir(parents=True,exist_ok=True); local.write_bytes(data)
   return {'name':name,'sha256':sha(data),'bytes':len(data)}
  with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool: entries=list(pool.map(inspect,names))
  if action=='inventory':
   save('inventory.json',{'blobs':entries})
   print(json.dumps({'widgetBlobs':len(entries),'inventorySaved':True}));raise SystemExit(0)
  if action=='prepare':
   if (OUT/'before.json').exists(): raise RuntimeError('existing backup must not be replaced')
   baseline=json.loads((ROOT/'artifacts/apim-doc-swagger-pkce-deployment-2026-11-23/after-swagger.json').read_text())
   editorial={}
   available={item['name'] for item in collection('/contentTypes')}
   if available!=set(baseline['contentSha256']): raise RuntimeError('content types changed')
   for kind in baseline['contentSha256']:
    editorial[kind]=sha(canonical(sorted(collection('/contentTypes/'+kind+'/contentItems'),key=lambda x:x['id'])))
    if editorial[kind].upper()!=baseline['contentSha256'][kind]: raise RuntimeError('unrelated editorial changes')
   portal=sha(canonical(arm('/portalconfigs/default')['properties']))
   if portal.upper()!=baseline['portalConfigSha256']: raise RuntimeError('portal configuration changed')
   revisions=collection('/portalRevisions'); current=[r['name'] for r in revisions if r['properties'].get('isCurrent')]
   save('before.json',{'resourceId':RID,'revision':current,'editorial':editorial,'portalConfig':portal,'blobs':entries})
   dist=ROOT/('azure-api-management-widget-'+widget)/'dist'
   manifest=[{'file':f.relative_to(dist).as_posix(),'sha256':sha(f.read_bytes()),'bytes':f.stat().st_size} for f in sorted(dist.rglob('*')) if f.is_file()]
   save('build-manifest.json',manifest)
   print(json.dumps({'target':RID,'widget':widget,'backupFiles':sum(n.startswith(prefix) or n==config for n in names),'buildFiles':len(manifest),'revision':current,'editorialChanges':[]}))
  else:
   before=json.loads((OUT/'before.json').read_text())
   reference=json.loads((OUT/'verification-before.json').read_text()) if (OUT/'verification-before.json').exists() else before
   old={e['name']:e for e in reference['blobs']}; new={e['name']:e for e in entries}
   unrelated=[n for n in set(old)|set(new) if not n.startswith(prefix) and n!=config and old.get(n)!=new.get(n)]
   manifest=json.loads((OUT/'build-manifest.json').read_text()); expected={prefix+e['file']:e['sha256'] for e in manifest}; actual={n:e['sha256'] for n,e in new.items() if n.startswith(prefix)}
   original=json.loads((OUT/'original'/config).read_text()); current=json.loads(blob(config));original.pop('deployedOn',None);current.pop('deployedOn',None)
   report={'unrelatedChanges':unrelated,'manifestMatches':expected==actual,'configPreserved':original==current,'blobs':entries};save('after.json',report)
   print(json.dumps({k:v for k,v in report.items() if k!='blobs'}))
   if unrelated or expected!=actual or original!=current: raise RuntimeError('deployment verification failed')
except Exception as e:
 print('STOPPED',type(e).__name__,getattr(e,'code',''),str(e) if isinstance(e,RuntimeError) else '')
 raise SystemExit(1)
