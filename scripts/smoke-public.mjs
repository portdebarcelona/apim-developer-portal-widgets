// Fresh anonymous context only: no user profile, credential capture, screenshots or traces.
import {chromium} from '@playwright/test';
import fs from 'node:fs';
const origin='https://apim-cmn-pre.developer.azure-api.net';
const targets=[['cw-apislist','/apis'],['cw-apisperapp','/apis-apps'],['cw-prodbygroups','/apis-equipos'],
 ['cw-api-documentation','/custom-api-details#api=apb-api-notification-v1'],['cw-api-documentation-swagger','/custom-apis-swagger#api=apb-api-notification-v1']];
const browser=await chromium.launch({headless:true});const results=[];
try {
 for(const [widget,route] of targets){
  const page=await browser.newPage();
  const result={widget,authentication:'anonymous',frameLoaded:false,scriptErrors:0,corsErrors:0,resourceFailures:[]};
  page.on('pageerror',e=>{if((e.stack||'').includes('/custom-widgets/'+widget+'/'))result.scriptErrors++;});
  page.on('console',m=>{if(m.type()==='error'&&/CORS policy|cross-origin request/i.test(m.text()))result.corsErrors++;});
  page.on('response',r=>{const u=new URL(r.url());if(u.origin===origin&&u.pathname.startsWith('/content/custom-widgets/'+widget+'/')&&r.status()>=400)result.resourceFailures.push({path:u.pathname,status:r.status()});});
  try{
   await page.goto(origin+route,{waitUntil:'networkidle',timeout:45000});
   const deadline=Date.now()+15000;let frame;
   while(Date.now()<deadline){frame=page.frames().find(f=>f.url().startsWith(origin+'/content/custom-widgets/'+widget+'/'));if(frame)break;await page.waitForTimeout(250);}
   if(frame){await frame.waitForFunction(()=>!!document.body?.textContent?.trim(),{},{timeout:15000});result.frameLoaded=true;}
  }catch(e){result.failure=e.name;}
  results.push(result);await page.close();
 }
 fs.writeFileSync('artifacts/apim-data-api-recovery-2026-11-30/runtime-public-anonymous.json',JSON.stringify(results,null,2));
 console.log(JSON.stringify(results));
}finally{await browser.close();}
