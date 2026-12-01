import {AvailabilityError, hasVisibleApis, type Failure, type PortalContext} from './data-api/client';
export type Availability = {kind: 'Loading' | 'HasApis' | 'NoApis'} |
  {kind: 'Error'; reason: Failure; status?: number};
export type ContextProvider = () => Promise<PortalContext>;

/** Each refresh obtains current context; there is no catalog or credential cache. */
export class AvailabilityController {
  private active?: AbortController;
  private generation = 0;
  private disposed = false;
  constructor(private context: ContextProvider, private origin: string,
    private publish: (state: Availability) => void, private fetcher: typeof fetch = fetch,
    private timeoutMs = 15000) {}

  async refresh(): Promise<void> {
    if (this.disposed) return;
    const generation = ++this.generation;
    this.active?.abort();
    const controller = this.active = new AbortController();
    this.publish({kind: 'Loading'});
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    let detach = () => {};
    try {
      const cancelled = new Promise<never>((_, reject) => {
        const abort = () => reject(new AvailabilityError('timeout'));
        controller.signal.addEventListener('abort', abort, {once: true});
        detach = () => controller.signal.removeEventListener('abort', abort);
      });
      // Race covers both a missing parent response and the HTTP request.
      const check = async () => {
        const context = await this.context();
        if (controller.signal.aborted) throw new AvailabilityError('timeout');
        return hasVisibleApis(context, this.origin, controller.signal, this.fetcher);
      };
      const hasApis = await Promise.race([check(), cancelled]);
      if (!this.disposed && generation === this.generation) this.publish({kind: hasApis ? 'HasApis' : 'NoApis'});
    } catch (error) {
      if (!this.disposed && generation === this.generation) {
        const failure = controller.signal.aborted ? new AvailabilityError('timeout') :
          error instanceof AvailabilityError ? error : new AvailabilityError('context');
        this.publish({kind: 'Error', reason: failure.reason, status: failure.status});
      }
    } finally { clearTimeout(timer); detach(); }
  }
  dispose() { this.disposed = true; this.generation++; this.active?.abort(); }
}

export function isHome(href: string, origin: string): boolean {
  try {
    const u = new URL(href);
    if (u.origin !== origin) return false;
    const location = (u.pathname + u.hash).toLowerCase();
    return location === '/' || location === '#/' || location.endsWith('/home') || location.endsWith('#/home');
  } catch { return false; }
}
