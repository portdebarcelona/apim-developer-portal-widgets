import {test, expect, type Page, type Route} from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
const cors = {'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Authorization, Accept', 'Access-Control-Allow-Methods': 'GET, OPTIONS'};
async function respond(route: Route, value: unknown = [], status = 200) {
  if (route.request().method() === 'OPTIONS') return route.fulfill({status: 204, headers: cors});
  return route.fulfill({status, json: {value}, headers: cors});
}
async function harness(page: Page, entry = '/index.html', options: {original?: boolean; user?: string; home?: boolean} = {}) {
  await page.route(/\/\?fixture=toast$/, route => route.fulfill({contentType: 'text/html', body: `<!doctype html><html><body style='margin:0'><script>
    window.fixtureUser=${JSON.stringify(options.user ?? 'user-a')};
    window.addEventListener('message',event=>{
      if(!event.data?.askForSecretsMSAPIM?.instanceId)return;
      event.source.postMessage({askForSecretsMSAPIM:{managementApiUrl:location.origin+'/mapi',apiVersion:'2023-03-01-preview',userId:window.fixtureUser||undefined,token:'SyntheticBrowserFixture',parentLocation:{origin:location.origin,href:location.origin+${JSON.stringify(options.home === false ? '/products' : '/')}}}},'*');
    });</script><iframe id='fixture' style='width:900px;height:400px;border:0' sandbox='allow-scripts' src='${entry}?editorData=${encodeURIComponent(JSON.stringify({instanceId: 'fixture', environment: 'publishing', values: {}}))}'></iframe></body></html>`}));
  if (options.original) await page.route('**/original/**', async route => {
    const relative = new URL(route.request().url()).pathname.slice('/original/'.length);
    const file = path.resolve('original', relative);
    if (!file.startsWith(path.resolve('original') + path.sep)) throw new Error('Unsafe fixture path');
    await route.fulfill({body: fs.readFileSync(file), headers: cors, contentType: file.endsWith('.js') ? 'text/javascript' : file.endsWith('.css') ? 'text/css' : 'text/html'});
  });
  await page.goto('/?fixture=toast');
  return page.frameLocator('#fixture');
}
test('slow response never flashes notice; API without legacy groups hides it', async ({page}) => {
  let release!: () => void;
  const gate = new Promise<void>(r => { release = r; });
  await page.route('**/developer/**', async route => {
    if (route.request().method() !== 'OPTIONS') await gate;
    await respond(route, [{id: 'echo-api'}]);
  });
  const frame = await harness(page);
  await expect(frame.locator('[data-state]')).toHaveAttribute('data-state', 'Loading');
  await expect(frame.locator('.info-card')).toHaveCount(0);
  release(); await expect(frame.locator('[data-state]')).toHaveAttribute('data-state', 'HasApis');
  await expect(frame.locator('.info-card')).toHaveCount(0);
});
test('empty catalog preserves exact appearance, text and disabled button', async ({page}) => {
  await page.route('**/developer/**', route => respond(route));
  await page.route('**/mapi/**', route => respond(route));
  let frame = await harness(page);
  await expect(frame.locator('.info-card')).toBeVisible();
  await expect(frame.getByRole('button', {name: 'Solicitar acceso'})).toBeDisabled();
  await expect(frame.getByRole('button')).toHaveAttribute('title', 'No disponible en este momento');
  const current = await frame.locator('.info-card').screenshot(), text = await frame.locator('.info-card').innerText();
  frame = await harness(page, '/original/index.html', {original: true});
  await expect(frame.locator('.info-card')).toBeVisible();
  const original = await frame.locator('.info-card').screenshot();
  expect(text).toBe(await frame.locator('.info-card').innerText());
  expect(current.equals(original)).toBe(true);
});
for (const status of [401, 403, 404, 500]) test(`HTTP ${status} never shows permissions notice`, async ({page}) => {
  await page.route('**/developer/**', route => respond(route, [], status));
  const frame = await harness(page);
  await expect(frame.locator('[data-state]')).toHaveAttribute('data-state', 'Error');
  await expect(frame.locator('.info-card')).toHaveCount(0);
});
test('missing user and non-home pages never display notice', async ({page}) => {
  let calls = 0;
  await page.route('**/developer/**', route => { if (route.request().method() !== 'OPTIONS') calls++; return respond(route); });
  let frame = await harness(page, '/index.html', {user: ''});
  await expect(frame.locator('[data-state]')).toHaveAttribute('data-state', 'Error');
  expect(calls).toBe(0); await expect(frame.locator('.info-card')).toHaveCount(0);
  frame = await harness(page, '/index.html', {home: false});
  await expect(frame.locator('[data-state]')).toHaveAttribute('data-state', 'NoApis');
  await expect(frame.locator('.info-card')).toHaveCount(0);
});
test('session change rechecks context on focus', async ({page}) => {
  await page.route('**/developer/**', route => respond(route, route.request().url().includes('/user-b/') ? [{id: 'visible-api'}] : []));
  const frame = await harness(page); await expect(frame.locator('.info-card')).toBeVisible();
  await page.evaluate(() => { (window as any).fixtureUser = 'user-b'; });
  await page.frames()[1].evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(frame.locator('[data-state]')).toHaveAttribute('data-state', 'HasApis');
  await expect(frame.locator('.info-card')).toHaveCount(0);
});
