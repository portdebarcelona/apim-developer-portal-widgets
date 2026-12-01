// No Azure access unless BOTH --execute and the widget-specific confirmation are supplied.
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import './verify-original.mjs';
const root = path.resolve(import.meta.dirname, '..');
const subscription = '1b2f2b67-bfca-4ccc-87ee-f887cf98d217';
const resourceId = `subscriptions/${subscription}/resourceGroups/rg-apimgmt/providers/Microsoft.ApiManagement/service/apim-cmn-pre`;
const rollback = process.argv.includes('--rollback');
const source = path.join(root, rollback ? 'original' : 'dist');
function files(dir) {
  return fs.readdirSync(dir, {withFileTypes: true}).flatMap(x => x.isDirectory() ? files(path.join(dir, x.name)) : [path.join(dir, x.name)]);
}
const entries = files(source).filter(f => path.basename(f) !== 'manifest.json');
if (!entries.some(f => path.relative(source, f) === 'index.html') || !entries.some(f => path.relative(source, f) === 'editor.html')) {
  throw new Error('Missing build or original artifacts.');
}
console.log(JSON.stringify({mode: rollback ? 'rollback' : 'deploy', widget: 'cw-toastnotification', resourceId,
  publishPortal: false, files: entries.map(f => ({file: path.relative(source, f).replaceAll('\\', '/'),
    sha256: createHash('sha256').update(fs.readFileSync(f)).digest('hex')}))}, null, 2));
if (!process.argv.includes('--execute')) {
  console.log('DRY RUN: no Azure connection and no deployment.');
} else {
  if (process.env.APIM_TOAST_DEPLOY_CONFIRM !== 'apim-cmn-pre/cw-toastnotification') {
    throw new Error('Explicit widget-specific deployment confirmation is missing.');
  }
  const command = `az apim show --subscription ${subscription} --resource-group rg-apimgmt --name apim-cmn-pre --query id --output tsv`;
  const actual = process.platform === 'win32' ?
    execFileSync('cmd.exe', ['/d', '/s', '/c', command], {encoding: 'utf8'}) :
    execFileSync('az', command.split(' ').slice(1), {encoding: 'utf8'});
  if (actual.trim().replace(/^\//, '').toLowerCase() !== resourceId.toLowerCase()) throw new Error('Azure target mismatch.');
  // Stage only runtime files: never upload the manifest, test results or source.
  const staging = fs.mkdtempSync(path.join(root, '.deploy-staging-'));
  for (const file of entries) {
    const target = path.join(staging, path.relative(source, file));
    fs.mkdirSync(path.dirname(target), {recursive: true}); fs.copyFileSync(file, target);
  }
  try {
    const {deployNodeJS} = await import('@azure/api-management-custom-widgets-tools');
    const {AzureCliCredential} = await import('@azure/identity');
    // Reuse the existing CLI session; keep the access token only in process memory.
    const access = await new AzureCliCredential().getToken('https://management.azure.com/.default');
    await deployNodeJS({resourceId, managementApiEndpoint: 'https://management.azure.com',
      apiVersion: '2024-05-01', tokenOverride: `Bearer ${access.token}`}, 'cw-toastnotification',
      path.join(root, 'static/config.msapim.json'), {rootLocal: staging.replaceAll('\\', '/') + '/',
        interactiveBrowserCredentialOptions: {redirectUri: 'http://localhost:1337'}});
  } catch {
    // SDK error details can contain signed URLs. Do not print or persist them.
    console.error('Deployment failed. Runtime may be partially uploaded; use the verified rollback package.');
    process.exitCode = 1;
  } finally {
    // Only our literal, resolved staging directory inside this widget is removed.
    if (path.dirname(staging) === root && path.basename(staging).startsWith('.deploy-staging-')) fs.rmSync(staging, {recursive: true});
  }
}
