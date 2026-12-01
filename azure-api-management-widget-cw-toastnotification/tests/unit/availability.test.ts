import {afterEach, describe, expect, it, vi} from 'vitest';
import {AvailabilityController, isHome, type Availability} from '../../src/availability';
import {AvailabilityError, DATA_API_VERSION, hasVisibleApis, type PortalContext} from '../../src/data-api/client';
const origin = 'https://portal.example';
// Synthetic fixtures only: never real portal credentials.
const context: PortalContext = {managementApiUrl: origin + '/mapi', apiVersion: '2023-03-01-preview', userId: 'user-a', token: 'SyntheticTestValue'};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {status});
const run = (f: typeof fetch, ctx = context) => hasVisibleApis(ctx, origin, new AbortController().signal, f);
afterEach(() => vi.useRealTimers());

describe('Data API availability and credential boundaries', () => {
  it.each(['private-api', 'echo-api'])('counts %s without checking groups', async id => {
    const f = vi.fn<typeof fetch>().mockResolvedValue(json({value: [{id}], nextLink: null}));
    expect(await run(f)).toBe(true);
    const [url, options] = f.mock.calls[0], u = new URL(String(url));
    expect(u.pathname).toBe('/developer/users/user-a/apis');
    expect(Object.fromEntries(u.searchParams)).toEqual({'$top': '1', '$skip': '0', 'api-version': DATA_API_VERSION});
    expect(options).toMatchObject({method: 'GET', headers: {Authorization: context.token}, redirect: 'error', cache: 'no-store', credentials: 'same-origin'});
    expect(f).toHaveBeenCalledTimes(1);
  });
  it('only a valid complete empty collection means NoApis', async () => {
    expect(await run(vi.fn<typeof fetch>().mockResolvedValue(json({value: []})))).toBe(false);
  });
  it.each([401, 403, 404, 500])('does not treat HTTP %s as empty or fallback', async status => {
    const f = vi.fn<typeof fetch>().mockResolvedValue(json({value: []}, status));
    await expect(run(f)).rejects.toMatchObject({reason: 'http', status}); expect(f).toHaveBeenCalledTimes(1);
  });
  it('sanitizes connection errors', async () => {
    await expect(run(vi.fn<typeof fetch>().mockRejectedValue(new Error('untrusted transport details'))))
      .rejects.toMatchObject({reason: 'network', message: 'network'});
  });
  it.each([null, [], {}, {value: null}, {value: [{}]}, {value: ['api']}, {value: [], nextLink: 17}])('rejects malformed contract %j', async body => {
    await expect(run(vi.fn<typeof fetch>().mockResolvedValue(json(body)))).rejects.toMatchObject({reason: 'invalid-response'});
  });
  it('rejects non-JSON', async () => {
    await expect(run(vi.fn<typeof fetch>().mockResolvedValue(new Response('<html>login</html>')))).rejects.toMatchObject({reason: 'invalid-response'});
  });
  it.each([{...context, userId: undefined}, {...context, token: undefined}, {...context, userId: '../other'},
    {...context, managementApiUrl: 'https://external.example/mapi'}, {...context, managementApiUrl: origin + '/mapi?redirect=x'},
    {...context, managementApiUrl: 'https://user:pass@portal.example/mapi'}])('rejects unsafe/incomplete context before fetch', async ctx => {
    const f = vi.fn<typeof fetch>(); await expect(run(f, ctx)).rejects.toBeInstanceOf(AvailabilityError); expect(f).not.toHaveBeenCalled();
  });
  it('does not conclude empty before following an allowed continuation', async () => {
    const f = vi.fn<typeof fetch>().mockResolvedValueOnce(json({value: [], nextLink: '?$skip=1'})).mockResolvedValueOnce(json({value: [{id: 'visible-api'}]}));
    expect(await run(f)).toBe(true); expect(f).toHaveBeenCalledTimes(2);
  });
  it.each(['https://external.example/collect', '/developer/users/other/apis', '/mapi/apis', '?api-version=2023-03-01-preview',
    '?api-version=2022-04-01-preview&api-version=2023-03-01-preview'])('does not forward token to unsafe continuation %s', async nextLink => {
    const f = vi.fn<typeof fetch>().mockResolvedValue(json({value: [], nextLink}));
    await expect(run(f)).rejects.toMatchObject({reason: 'unsafe-url'}); expect(f).toHaveBeenCalledTimes(1);
  });
  it('rejects cyclic continuation', async () => {
    const f = vi.fn<typeof fetch>().mockResolvedValue(json({value: [], nextLink: '/developer/users/user-a/apis?$top=1&$skip=0&api-version=' + DATA_API_VERSION}));
    await expect(run(f)).rejects.toMatchObject({reason: 'unsafe-url'}); expect(f).toHaveBeenCalledTimes(1);
  });
});

describe('state and session lifecycle', () => {
  it('stays Loading for a slow request, then becomes HasApis', async () => {
    let resolve!: (r: Response) => void;
    const f = vi.fn<typeof fetch>().mockImplementation(() => new Promise(r => { resolve = r; }));
    const states: Availability[] = [], c = new AvailabilityController(async () => context, origin, s => states.push(s), f);
    const pending = c.refresh(); await vi.waitFor(() => expect(f).toHaveBeenCalled());
    expect(states).toEqual([{kind: 'Loading'}]); resolve(json({value: [{id: 'echo-api'}]})); await pending;
    expect(states.at(-1)).toEqual({kind: 'HasApis'}); c.dispose();
  });
  it('re-reads identity, clears prior NoApis and ignores stale results', async () => {
    let ctx = {...context}; let release!: (r: Response) => void;
    const f = vi.fn<typeof fetch>().mockResolvedValueOnce(json({value: []}))
      .mockImplementationOnce(() => new Promise(r => { release = r; })).mockResolvedValueOnce(json({value: [{id: 'private-api'}]}));
    const states: Availability[] = [], provider = vi.fn(async () => ctx), c = new AvailabilityController(provider, origin, s => states.push(s), f);
    await c.refresh(); expect(states.at(-1)?.kind).toBe('NoApis');
    const old = c.refresh(); await vi.waitFor(() => expect(f).toHaveBeenCalledTimes(2));
    ctx = {...context, userId: 'user-b', token: 'AnotherSyntheticTestValue'};
    await c.refresh(); release(json({value: []})); await old;
    expect(states.at(-1)?.kind).toBe('HasApis'); expect(provider).toHaveBeenCalledTimes(3);
    expect(String(f.mock.calls[2][0])).toContain('/users/user-b/apis'); c.dispose();
  });
  it('turns an expired session into Error then accepts refreshed context', async () => {
    let ctx = context;
    const f = vi.fn<typeof fetch>().mockResolvedValueOnce(json({}, 401)).mockResolvedValueOnce(json({value: [{id: 'api'}]}));
    const states: Availability[] = [], c = new AvailabilityController(async () => ctx, origin, s => states.push(s), f);
    await c.refresh(); expect(states.at(-1)).toMatchObject({kind: 'Error', status: 401});
    ctx = {...context, token: 'NewSyntheticTestValue'}; await c.refresh(); expect(states.at(-1)?.kind).toBe('HasApis'); c.dispose();
  });
  it('times out missing context without showing NoApis', async () => {
    vi.useFakeTimers(); const states: Availability[] = [];
    const c = new AvailabilityController(() => new Promise(() => {}), origin, s => states.push(s), fetch, 100);
    const p = c.refresh(); await vi.advanceTimersByTimeAsync(101); await p;
    expect(states.map(s => s.kind)).toEqual(['Loading', 'Error']); c.dispose();
  });
  it('rejects a context without userId as Error', async () => {
    const states: Availability[] = [], f = vi.fn<typeof fetch>();
    const c = new AvailabilityController(async () => ({...context, userId: undefined}), origin, s => states.push(s), f);
    await c.refresh(); expect(states.at(-1)).toMatchObject({kind: 'Error', reason: 'context'}); expect(f).not.toHaveBeenCalled(); c.dispose();
  });
  it('does not publish after disposal', async () => {
    const states: Availability[] = [], c = new AvailabilityController(() => new Promise(() => {}), origin, s => states.push(s));
    const p = c.refresh(); c.dispose(); await p; expect(states).toEqual([{kind: 'Loading'}]);
  });
  it.each(['/', '/home', '/#/home'])('recognizes home %s from trusted parent', location => {
    expect(isHome(origin + location, origin)).toBe(true); expect(isHome('https://external.example/', origin)).toBe(false); expect(isHome(origin + '/products', origin)).toBe(false);
  });
});
