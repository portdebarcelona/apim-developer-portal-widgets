import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
const [action,widget]=process.argv.slice(2);
const allowed=['cw-apislist','cw-apisperapp','cw-prodbygroups','cw-api-documentation','cw-api-documentation-swagger'];
if(!allowed.includes(widget)||!['deploy','verify-public','verify-original-public','rollback'].includes(action)) throw Error('Invalid recovery action');
const root=path.resolve(import.meta.dirname,'..');
const out=path.join(root,'artifacts/apim-data-api-recovery-2026-11-30',widget);
const prefix=`custom-widgets/data/${widget}/`;
const sha=b=>createHash('sha256').update(b).digest('hex');
const manifest=JSON.parse(fs.readFileSync(path.join(out,'build-manifest.json')));
if(action==='verify-public'||action==='verify-original-public') {
 const entries=action==='verify-public'?manifest:JSON.parse(fs.readFileSync(path.join(out,'before.json'))).blobs.filter(e=>e.name.startsWith(prefix)).map(e=>({file:e.name.slice(prefix.length),sha256:e.sha256}));
 const result=[];
 for(const e of entries){const r=await fetch(`https://apim-cmn-pre.developer.azure-api.net/content/custom-widgets/${widget}/${e.file}`,{cache:'no-store'});result.push({file:e.file,status:r.status,match:sha(Buffer.from(await r.arrayBuffer()))===e.sha256});}
 fs.writeFileSync(path.join(out,action+'.json'),JSON.stringify(result,null,2)); console.log(JSON.stringify({widget,files:result.length,mismatches:result.filter(e=>e.status!==200||!e.match)}));
 if(result.some(e=>e.status!==200||!e.match))process.exitCode=1;
} else {
 const rid='subscriptions/1b2f2b67-bfca-4ccc-87ee-f887cf98d217/resourceGroups/rg-apimgmt/providers/Microsoft.ApiManagement/service/apim-cmn-pre';
 const actual=execFileSync('cmd.exe',['/d','/s','/c','az apim show --subscription 1b2f2b67-bfca-4ccc-87ee-f887cf98d217 --resource-group rg-apimgmt --name apim-cmn-pre --query id -o tsv'],{encoding:'utf8'}).trim();
 if(actual.toLowerCase()!==('/'+rid).toLowerCase())throw Error('Target mismatch');
 const dist=action==='rollback'?path.join(out,'original',prefix):path.join(root,'azure-api-management-widget-'+widget,'dist');
 const expected=action==='rollback'?JSON.parse(fs.readFileSync(path.join(out,'before.json'))).blobs.filter(e=>e.name.startsWith(prefix)).map(e=>({file:e.name.slice(prefix.length),sha256:e.sha256})):manifest;
 const files=d=>fs.readdirSync(d,{withFileTypes:true}).flatMap(e=>e.isDirectory()?files(path.join(d,e.name)):[path.join(d,e.name)]);
 if(files(dist).length!==expected.length || expected.some(e=>sha(fs.readFileSync(path.join(dist,e.file)))!==e.sha256))throw Error('Artifact mismatch');
 try {
  const {AzureCliCredential}=await import('@azure/identity');const {deployNodeJS}=await import('@azure/api-management-custom-widgets-tools');
  const access=await new AzureCliCredential().getToken('https://management.azure.com/.default');
  let next=`https://management.azure.com/${rid}/portalRevisions?api-version=2024-05-01`;
  while(next){
   const url=new URL(next);
   if(url.protocol!=='https:'||url.hostname!=='management.azure.com'||!['','443'].includes(url.port)||url.pathname.toLowerCase()!==('/'+rid+'/portalRevisions').toLowerCase())throw Error('Unsafe revision continuation');
   const response=await fetch(url,{headers:{Authorization:`Bearer ${access.token}`},redirect:'error'});
   if(!response.ok)throw Error('Cannot verify publication queue');
   const body=await response.json();
   if(body.value.some(r=>['pending','publishing'].includes(r.properties.status)))throw Error('Publication still in progress; no upload started');
   next=body.nextLink;
  }
  await deployNodeJS({resourceId:rid,managementApiEndpoint:'https://management.azure.com',apiVersion:'2024-05-01',tokenOverride:`Bearer ${access.token}`},widget,path.join(root,'azure-api-management-widget-'+widget,'static/config.msapim.json'),{rootLocal:dist.replaceAll('\\','/')+'/'});
 }catch{console.error('Deployment stopped; inspect sanitized verification and use the original backup if rollback is authorized.');process.exitCode=1;}
}
