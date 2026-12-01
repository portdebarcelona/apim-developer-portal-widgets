/** Kept independent of Vue and the widget SDK for later reuse. */
export const DATA_API_VERSION = '2022-04-01-preview';
export interface PortalContext {
  managementApiUrl: string;
  apiVersion: string;
  userId?: string;
  token?: string;
}
export type Failure = 'context' | 'http' | 'network' | 'invalid-response' | 'unsafe-url' | 'timeout';
export class AvailabilityError extends Error {
  constructor(readonly reason: Failure, readonly status?: number) {
    // Never include URLs, user identifiers, response bodies or tokens in errors.
    super(reason);
  }
}

function trustedOrigin(value: string): string {
  const u = new URL(value);
  const local = u.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname);
  if ((!local && u.protocol !== 'https:') || u.username || u.password || u.href !== u.origin + '/') {
    throw new AvailabilityError('unsafe-url');
  }
  return u.origin;
}

export async function hasVisibleApis(context: PortalContext, expectedOrigin: string,
  signal: AbortSignal, fetcher: typeof fetch = fetch): Promise<boolean> {
  const origin = trustedOrigin(expectedOrigin);
  if (!context.userId || !/^[\w-]{1,256}$/.test(context.userId) || !context.token?.trim()) {
    throw new AvailabilityError('context');
  }
  let supplied: URL;
  try { supplied = new URL(context.managementApiUrl); }
  catch { throw new AvailabilityError('unsafe-url'); }
  if (supplied.origin !== origin || supplied.username || supplied.password || supplied.search || supplied.hash ||
      !['/', '/mapi', '/mapi/', '/developer', '/developer/'].includes(supplied.pathname)) {
    throw new AvailabilityError('unsafe-url');
  }
  // The SDK's apiVersion describes MAPI. Do not mutate it or reuse it for Data API.
  const pathname = `/developer/users/${encodeURIComponent(context.userId)}/apis`;
  let url = new URL(pathname, origin);
  url.search = new URLSearchParams({'$top': '1', '$skip': '0', 'api-version': DATA_API_VERSION}).toString();
  const visited = new Set<string>();
  for (let page = 0; page < 32; page++) {
    if (url.origin !== origin || url.pathname !== pathname || url.username || url.password || url.hash ||
        url.searchParams.getAll('api-version').length > 1 ||
        (url.searchParams.has('api-version') && url.searchParams.get('api-version') !== DATA_API_VERSION)) throw new AvailabilityError('unsafe-url');
    url.searchParams.set('api-version', DATA_API_VERSION);
    if (visited.has(url.href)) throw new AvailabilityError('unsafe-url');
    visited.add(url.href);
    let response: Response;
    try {
      response = await fetcher(url.href, {
        method: 'GET', headers: {Authorization: context.token, Accept: 'application/json'},
        signal, cache: 'no-store', credentials: 'same-origin', redirect: 'error',
      });
    } catch (error) {
      if (signal.aborted) throw error;
      throw new AvailabilityError('network');
    }
    if (!response.ok) throw new AvailabilityError('http', response.status);
    let body: unknown;
    try { body = await response.json(); }
    catch { throw new AvailabilityError('invalid-response'); }
    if (!body || typeof body !== 'object' || !('value' in body) || !Array.isArray(body.value) ||
        body.value.some(item => !item || typeof item !== 'object' || typeof item.id !== 'string' || !item.id)) {
      throw new AvailabilityError('invalid-response');
    }
    // Any visible API counts, including Echo and other public APIs.
    if (body.value.length > 0) return true;
    const next = 'nextLink' in body ? body.nextLink : undefined;
    if (next === null || next === undefined || next === '') return false;
    if (typeof next !== 'string') throw new AvailabilityError('invalid-response');
    try { url = new URL(next, url); }
    catch { throw new AvailabilityError('unsafe-url'); }
  }
  // Never call a truncated/looping collection an empty catalog.
  throw new AvailabilityError('invalid-response');
}
