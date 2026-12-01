import {test,expect,type Page} from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
const cors={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'Authorization,Accept','Access-Control-Allow-Methods':'GET,OPTIONS'};
async function mount(page:Page,status=200,empty=false){
 await page.route('**/assets/**',route=>{
  const relative=new URL(route.request().url()).pathname.slice('/assets/'.length);
  if(relative.includes('/')||relative.includes('..'))throw Error('Unsafe fixture');
  const file=path.resolve('azure-api-management-widget-cw-apislist/dist/assets',relative);
  return route.fulfill({body:fs.readFileSync(file),headers:cors,contentType:file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':'font/ttf'});
 });
 await page.route('**/developer/**',route=>{
  if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers:cors});
  const u=new URL(route.request().url());
  expect(u.pathname).toBe('/developer/users/fixture/apis');
  const second=u.searchParams.get('$skip')==='100';
  return route.fulfill({status,headers:cors,json:{value:empty?[]:second?[{id:'other',name:'Second API'}]:[{id:'sample-v1',name:'Sample API',apiVersion:'1'},{id:'sample-v2',name:'Sample API',apiVersion:'2'}],nextLink:empty||second?undefined:locationOrigin+'/developer/users/fixture/apis?$skip=100'}});
 });
 await page.route('**/?harness=recovery',route=>route.fulfill({contentType:'text/html',body:`<script>addEventListener('message',e=>{if(e.data?.askForSecretsMSAPIM)e.source.postMessage({askForSecretsMSAPIM:{managementApiUrl:location.origin+'/mapi',apiVersion:'unused',userId:'fixture',token:'SyntheticFixture',parentLocation:{origin:location.origin,href:location.origin+'/'}}},'*')})</script><iframe id="widget" sandbox="allow-scripts" src="/index.html?editorData=${encodeURIComponent(JSON.stringify({instanceId:'fixture',environment:'publishing',values:{}}))}"></iframe>`}));
 await page.goto('/?harness=recovery'); return page.frameLocator('#widget');
}
const locationOrigin='http://127.0.0.1:3178';
test('collects remote pages and keeps version grouping, search and view toggles',async({page})=>{
 const f=await mount(page);
 await expect(f.locator('.loading')).toHaveCount(0);
 await expect(f.locator('.error-panel')).toHaveCount(0);
 await expect(f.getByText('Second API',{exact:true}).first()).toBeVisible();
 await f.getByRole('textbox',{name:'Buscar APIs'}).fill('Sample');
 await expect(f.getByText('Second API',{exact:true})).toHaveCount(0);
 await expect(f.getByText('Sample API',{exact:true}).first()).toBeVisible();
 await f.getByRole('button',{name:'Vista de tarjetas'}).click();
 await expect(f.getByText('Sample API',{exact:true}).first()).toBeVisible();
});
for(const status of [401,403,404,500])test(`HTTP ${status} is an error, not an empty catalog`,async({page})=>{
 const f=await mount(page,status);await expect(f.locator('.error-panel')).toContainText(String(status));await expect(f.locator('.no-data')).toHaveCount(0);
});
test('empty collection has a distinct state',async({page})=>{const f=await mount(page,200,true);await expect(f.locator('.no-data')).toBeVisible();await expect(f.locator('.error-panel')).toHaveCount(0);});
