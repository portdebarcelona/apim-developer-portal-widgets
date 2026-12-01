import {test,expect} from '@playwright/test';
import {mount,cors} from './harness';
test('bulk associations preserve app grouping, versions and filtering',async({page})=>{
 await page.route('**/developer/**',route=>{
  if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers:cors});
  const second=new URL(route.request().url()).searchParams.get('$skip')==='100';
  return route.fulfill({headers:cors,json:{value:second?[{api:{id:'sample-v2',name:'Sample',apiVersion:'2'},tag:{id:'app',name:'app:Logistics'}}]:[{api:{id:'sample-v1',name:'Sample',apiVersion:'1'},tag:{id:'app',name:'app:Logistics'}},{api:{id:'untagged',name:'No tag'}}],nextLink:second?undefined:'/developer/users/fixture/apisByTags?$skip=100'}});
 });
 const f=await mount(page,'apisperapp');await expect(f.locator('.app-name')).toHaveText('Logistics');await f.locator('.table-row').click();await expect(f.getByText('Sample',{exact:true})).toBeVisible();await expect(f.locator('select option')).toHaveCount(2);await expect(f.getByText('No tag',{exact:true})).toHaveCount(0);
 await f.getByPlaceholder('Buscar aplicaciones o APIs...').fill('absent');await expect(f.locator('.table-row')).toHaveCount(0);
});
for(const status of [404,500])test(`association error ${status} is not untagged data`,async({page})=>{
 await page.route('**/developer/**',r=>r.request().method()==='OPTIONS'?r.fulfill({status:204,headers:cors}):r.fulfill({status,headers:cors,json:{}}));
 const f=await mount(page,'apisperapp');await expect(f.locator('.error-panel')).toContainText(String(status));
});
