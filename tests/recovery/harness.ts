import type {Page} from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
export const cors={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'Authorization,Accept','Access-Control-Allow-Methods':'GET,OPTIONS'};
export async function mount(page:Page,widget:string){
 await page.route('**/assets/**',route=>{
  const file=new URL(route.request().url()).pathname.slice('/assets/'.length);
  if(file.includes('/')||file.includes('..'))throw Error('Unsafe fixture');
  return route.fulfill({body:fs.readFileSync(path.resolve(`azure-api-management-widget-cw-${widget}/dist/assets`,file)),headers:cors,contentType:file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':'font/ttf'});
 });
 await page.route('**/?harness=recovery',route=>route.fulfill({contentType:'text/html',body:`<script>addEventListener('message',e=>{if(e.data?.askForSecretsMSAPIM)e.source.postMessage({askForSecretsMSAPIM:{managementApiUrl:location.origin+'/mapi',apiVersion:'unused',userId:'fixture',token:'SyntheticFixture',parentLocation:{origin:location.origin,href:location.origin+'/'}}},'*')})</script><iframe id="widget" sandbox="allow-scripts" src="/index.html?editorData=${encodeURIComponent(JSON.stringify({instanceId:'fixture',environment:'publishing',values:{}}))}"></iframe>`}));
 await page.goto('/?harness=recovery');return page.frameLocator('#widget');
}
