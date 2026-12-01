import {test,expect} from '@playwright/test';
import {mount,cors} from './harness';
test('visible products remain visible without subscriptions and API versions expand',async({page})=>{
 await page.route('**/developer/**',route=>{
  if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers:cors});
  const p=new URL(route.request().url()).pathname;
  const value=p.endsWith('/subscriptions')?[]:p.endsWith('/products')?[{id:'team',name:'Team logistics'}]:[{id:'sample-v1',name:'Sample',apiVersion:'1'},{id:'sample-v2',name:'Sample',apiVersion:'2'}];
  return route.fulfill({headers:cors,json:{value}});
 });
 const f=await mount(page,'prodbygroups');await expect(f.getByText('Team logistics',{exact:true})).toBeVisible();await f.locator('.table-row').click();await expect(f.getByText('Sample',{exact:true})).toBeVisible();await expect(f.locator('select option')).toHaveCount(2);
});
for(const operation of ['subscriptions','products','apis'])test(`failed ${operation} is not empty data`,async({page})=>{
 await page.route('**/developer/**',r=>{
  if(r.request().method()==='OPTIONS')return r.fulfill({status:204,headers:cors});
  const p=new URL(r.request().url()).pathname;
  return r.fulfill({status:p.endsWith('/'+operation)?500:200,headers:cors,json:{value:p.endsWith('/products')?[{id:'team',name:'Team logistics'}]:[]}});
 });
 const f=await mount(page,'prodbygroups');await expect(f.locator('.error-panel')).toContainText('500');
});
