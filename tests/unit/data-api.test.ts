import {describe,it,expect,vi} from 'vitest';
import {createDataApiClient,normalizeResource} from '../../shared/data-api/client';
const origin='https://portal.example';
const ctx={managementApiUrl:origin+'/mapi',userId:'test-user',token:'synthetic-test-only'};
const signal=new AbortController().signal;
const api={id:'notification-v1',name:'Notification',apiVersion:'1',description:'Description'};
const json=(v:unknown,status=200)=>new Response(JSON.stringify(v),{status});
describe('shared Data API client',()=>{
 it('normalizes Data API IDs, names and versions for existing views',()=>{
  expect(normalizeResource(api)).toMatchObject({id:'notification-v1',name:'notification-v1',properties:{displayName:'Notification',apiVersion:'1'}});
 });
 it('does not copy credentials or arbitrary fields into view contracts',()=>{
  expect(normalizeResource({...api,primaryKey:'synthetic',token:'synthetic'}).properties).not.toHaveProperty('primaryKey');
 });
 it('collects every page using the user route and the original authorization header',async()=>{
  const fetcher=vi.fn().mockResolvedValueOnce(json({value:[api],nextLink:origin+'/developer/users/test-user/apis?$skip=1'})).mockResolvedValueOnce(json({value:[{...api,id:'other'}]}));
  const result=await createDataApiClient(async()=>ctx,origin,fetcher).listApis(signal);
  expect(result).toHaveLength(2);
  expect(fetcher.mock.calls[0][0]).toContain('/developer/users/test-user/apis?');
  for(const [url,options] of fetcher.mock.calls){expect(url).toContain('api-version=2022-04-01-preview');expect(options.headers.Authorization).toBe(ctx.token);expect(options.redirect).toBe('error');}
 });
 for(const status of [401,403,404,500]) it(`rejects HTTP ${status} rather than returning an empty catalog`,async()=>{
  await expect(createDataApiClient(async()=>ctx,origin,vi.fn().mockResolvedValue(json({},status))).listApis()).rejects.toMatchObject({kind:'http',status});
 });
 for(const link of ['https://other.example/developer/users/test-user/apis','/developer/users/other/apis','/mapi/apis','/developer/users/test-user/apis?api-version=wrong','/developer/users/test-user/apis?api-version=2022-04-01-preview&api-version=2022-04-01-preview']) it('blocks unsafe continuation '+link,async()=>{
  const fetcher=vi.fn().mockResolvedValue(json({value:[],nextLink:link}));
  await expect(createDataApiClient(async()=>ctx,origin,fetcher).listApis()).rejects.toMatchObject({kind:'unsafe-url'});
  expect(fetcher).toHaveBeenCalledTimes(1);
 });
 it('rejects a different context origin before sending credentials',async()=>{
  const fetcher=vi.fn();await expect(createDataApiClient(async()=>({...ctx,managementApiUrl:'https://other.example/mapi'}),origin,fetcher).listApis()).rejects.toMatchObject({kind:'unsafe-url'});expect(fetcher).not.toHaveBeenCalled();
 });
 it('rejects missing user context',async()=>{await expect(createDataApiClient(async()=>({...ctx,userId:undefined}),origin,vi.fn()).listApis()).rejects.toMatchObject({kind:'context'});});
 it('accepts a truly empty catalog',async()=>{expect(await createDataApiClient(async()=>ctx,origin,vi.fn().mockResolvedValue(json({value:[]}))).listApis()).toEqual([]);});
 it('rejects invalid responses',async()=>{await expect(createDataApiClient(async()=>ctx,origin,vi.fn().mockResolvedValue(json({}))).listApis()).rejects.toMatchObject({kind:'invalid-response'});});
 it('rejects network failure without exposing its message',async()=>{await expect(createDataApiClient(async()=>ctx,origin,vi.fn().mockRejectedValue(new Error('sensitive-url'))).listApis()).rejects.toThrow('Data API: network');});
 it('discards a collection if the user changes while it is loading',async()=>{
  const provider=vi.fn().mockResolvedValueOnce(ctx).mockResolvedValue({...ctx,userId:'other-user'});
  await expect(createDataApiClient(provider,origin,vi.fn().mockResolvedValue(json({value:[api]}))).listApis()).rejects.toMatchObject({kind:'session'});
 });
 it('does not expose context provider error details',async()=>{
  await expect(createDataApiClient(async()=>{throw Error('sensitive-context');},origin,vi.fn()).listApis()).rejects.toThrow('Data API: context');
 });
 it('collects API/tag associations including an untagged API and several tags',async()=>{
  const fetcher=vi.fn().mockResolvedValue(json({value:[{api,tag:{name:'app:one'}},{api,tag:{name:'app:two'}},{api:{...api,id:'untagged'}}]}));
  const result=await createDataApiClient(async()=>ctx,origin,fetcher).applicationCatalog();
  expect(result.apis).toHaveLength(2);expect([...result.tags.get(api.id)!]).toEqual(['app:one','app:two']);expect([...result.tags.get('untagged')!]).toEqual([]);
  expect(fetcher.mock.calls[0][0]).toContain('/developer/users/test-user/apisByTags?');
 });
 it('rejects malformed tag associations instead of declaring APIs untagged',async()=>{
  await expect(createDataApiClient(async()=>ctx,origin,vi.fn().mockResolvedValue(json({value:[{api,tag:{}}]}))).applicationCatalog()).rejects.toMatchObject({kind:'invalid-response'});
 });
 it('discards subscription keys and retains state/scope',async()=>{
  const result=await createDataApiClient(async()=>ctx,origin,vi.fn().mockResolvedValue(json({value:[{id:'subscription',scope:'/products/team',state:'Active',primaryKey:'synthetic-primary',secondaryKey:'synthetic-secondary'}]}))).subscriptions();
  expect(result[0].properties).toMatchObject({scope:'/products/team',state:'Active'});expect(JSON.stringify(result)).not.toContain('synthetic-primary');expect(JSON.stringify(result)).not.toContain('synthetic-secondary');
 });
 it('uses native export negotiation and a user-scoped path',async()=>{
  const fetcher=vi.fn().mockResolvedValue(json({openapi:'3.0.1',paths:{}}));
  await createDataApiClient(async()=>ctx,origin,fetcher).exportApi('sample;rev=2');
  expect(fetcher.mock.calls[0][0]).toContain('/developer/users/test-user/apis/sample%3Brev%3D2?');
  expect(fetcher.mock.calls[0][0]).toContain('export=true');expect(fetcher.mock.calls[0][1].headers.Accept).toBe('application/vnd.oai.openapi+json');
 });
 it('never queries a global authorization-server collection',async()=>{
  const fetcher=vi.fn().mockResolvedValue(json({value:[{id:'auth',clientId:'public-client',clientSecret:'synthetic-secret'}]}));
  const servers=await createDataApiClient(async()=>ctx,origin,fetcher).oauthServers('sample');
  expect(fetcher.mock.calls[0][0]).toContain('/developer/users/test-user/apis/sample/authServers/oauth2?');expect(JSON.stringify(servers)).not.toContain('synthetic-secret');
 });
});
