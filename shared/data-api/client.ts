export const DATA_API_VERSION = '2022-04-01-preview';
export interface PortalContext {managementApiUrl: string; apiVersion?: string; userId?: string; token?: string}
export class DataApiError extends Error {
  constructor(readonly kind: 'context'|'unsafe-url'|'http'|'network'|'invalid-response'|'session', readonly status?: number) {
    super(status ? `Data API: HTTP ${status}` : `Data API: ${kind}`);
  }
}
export interface Resource {id: string; name: string; properties: Record<string, any>}
const object = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v);
export function normalizeResource(value: unknown): Resource {
  if (!object(value) || typeof value.id !== 'string' || !value.id) throw new DataApiError('invalid-response');
  // Data API uses id for routing and name for display. Keep existing view contracts.
  const id = value.id.split('/').filter(Boolean).pop()!;
  if (!/^[\w.;=-]{1,300}$/.test(id)) throw new DataApiError('invalid-response');
  const source = object(value.properties) ? value.properties : value;
  const properties: Record<string, any> = {};
  for (const key of ['description','apiVersion','apiVersionSetId','subscriptionRequired','authenticationSettings',
    'subscriptionKeyParameterNames','path','protocols','type','state','scope','approvalRequired']) {
    if (source[key] !== undefined) properties[key] = source[key];
  }
  properties.displayName = source.displayName ?? source.name ?? id;
  return {id: value.id, name: id, properties};
}

export function createDataApiClient(getContext: () => Promise<PortalContext>, expectedOrigin: string,
  fetcher: typeof fetch = fetch) {
  const origin = new URL(expectedOrigin);
  if (origin.href !== origin.origin+'/' || origin.username || origin.password ||
    (origin.protocol !== 'https:' && !(origin.protocol === 'http:' && ['localhost','127.0.0.1','[::1]'].includes(origin.hostname)))) throw new DataApiError('unsafe-url');
  async function context(): Promise<PortalContext> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const c = await Promise.race([getContext(), new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new DataApiError('context')),15000);
      })]);
      let base: URL;
      try {base=new URL(c.managementApiUrl);} catch {throw new DataApiError('context');}
      if (base.origin!==origin.origin || base.username || base.password || base.search || base.hash ||
        !['/','/mapi','/mapi/','/developer','/developer/'].includes(base.pathname)) throw new DataApiError('unsafe-url');
      if (!c.userId || !/^[\w-]{1,256}$/.test(c.userId) || !c.token?.trim()) throw new DataApiError('context');
      return c;
    } catch(error) {
      if(error instanceof DataApiError)throw error;
      throw new DataApiError('context');
    } finally {clearTimeout(timer);}
  }
  async function read(url: URL, c: PortalContext, signal?: AbortSignal, accept='application/json') {
    let response: Response;
    try {
      const timeout=AbortSignal.timeout(15000);
      response=await fetcher(url.href,{method:'GET',credentials:'same-origin',cache:'no-store',redirect:'error',
        signal: signal ? (AbortSignal as typeof AbortSignal & {any(signals: AbortSignal[]): AbortSignal}).any([signal,timeout]) : timeout,headers:{Authorization:c.token!,Accept:accept}});
    } catch {if(signal?.aborted) throw new DOMException('Aborted','AbortError'); throw new DataApiError('network');}
    if(!response.ok) throw new DataApiError('http',response.status);
    try {return await response.json();} catch {throw new DataApiError('invalid-response');}
  }
  function checked(url: URL, pathname: string): URL {
    if(url.origin!==origin.origin || url.pathname!==pathname || url.username || url.password || url.hash ||
      url.searchParams.getAll('api-version').length>1 ||
      (url.searchParams.has('api-version') && url.searchParams.get('api-version')!==DATA_API_VERSION)) throw new DataApiError('unsafe-url');
    url.searchParams.set('api-version',DATA_API_VERSION); return url;
  }
  async function list<T>(route: string, mapper: (value: unknown)=>T, signal?: AbortSignal): Promise<T[]> {
    let c=await context();
    const user=c.userId;
    const pathname=`/developer/users/${encodeURIComponent(c.userId!)}/${route}`;
    let url=new URL(pathname+'?$top=100&$skip=0',origin);
    const seen=new Set<string>(); const result: T[]=[];
    for(let page=0;page<10000;page++) {
      if(page>0){c=await context();if(c.userId!==user)throw new DataApiError('session');}
      checked(url,pathname);
      if(seen.has(url.href)) throw new DataApiError('invalid-response');
      seen.add(url.href);
      const body=await read(url,c,signal);
      if(!object(body) || !Array.isArray(body.value)) throw new DataApiError('invalid-response');
      result.push(...body.value.map(mapper));
      if(body.nextLink===null || body.nextLink===undefined || body.nextLink==='') {
        if((await context()).userId!==user)throw new DataApiError('session');
        return result;
      }
      if(typeof body.nextLink!=='string') throw new DataApiError('invalid-response');
      try {url=checked(new URL(body.nextLink,url),pathname);} catch {throw new DataApiError('unsafe-url');}
    }
    throw new DataApiError('invalid-response');
  }
  function id(value: string) {
    if(!/^[\w.;=-]{1,300}$/.test(value)) throw new DataApiError('unsafe-url');
    return encodeURIComponent(value);
  }
  async function apiJson(apiId: string, signal?: AbortSignal, exportDocument=false) {
    const c=await context(); const pathname=`/developer/users/${encodeURIComponent(c.userId!)}/apis/${id(apiId)}`;
    const url=checked(new URL(pathname,origin),pathname);
    if(exportDocument)url.searchParams.set('export','true');
    return read(url,c,signal,exportDocument?'application/vnd.oai.openapi+json':'application/json');
  }
  return {
    listApis: (signal?: AbortSignal)=>list('apis',normalizeResource,signal),
    listProducts: (signal?: AbortSignal)=>list('products',normalizeResource,signal),
    productApis: (product: string,signal?: AbortSignal)=>list(`products/${id(product)}/apis`,normalizeResource,signal),
    // Subscription keys are deliberately discarded before returning any view data.
    subscriptions: (signal?: AbortSignal)=>list('subscriptions',normalizeResource,signal),
    async applicationCatalog(signal?: AbortSignal) {
      const pairs=await list('apisByTags',value=>{
        if(!object(value) || !object(value.api))throw new DataApiError('invalid-response');
        const api=normalizeResource(value.api);
        if(value.tag!=null && (!object(value.tag)||typeof value.tag.name!=='string'))throw new DataApiError('invalid-response');
        return {api,tag:value.tag?.name as string|undefined};
      },signal);
      const apis=new Map<string,Resource>(), tags=new Map<string,Set<string>>();
      for(const {api,tag} of pairs){apis.set(api.name,api);if(!tags.has(api.name))tags.set(api.name,new Set());if(tag)tags.get(api.name)!.add(tag);}
      return {apis:[...apis.values()],tags};
    },
    api: async (apiId: string,signal?: AbortSignal)=>normalizeResource(await apiJson(apiId,signal)),
    exportApi: (apiId: string,signal?: AbortSignal)=>apiJson(apiId,signal,true),
    oauthServers: (apiId: string,signal?: AbortSignal)=>list(`apis/${id(apiId)}/authServers/oauth2`,value=>{
      if(!object(value)||typeof value.id!=='string')throw new DataApiError('invalid-response');
      const result: Record<string, any>={};
      for(const key of ['id','name','clientId','authorizationEndpoint','tokenEndpoint','grantTypes','defaultScope','scopes']) if(value[key]!==undefined) result[key]=value[key];
      return result;
    },signal),
  };
}
export type DataApiClient = ReturnType<typeof createDataApiClient>;
