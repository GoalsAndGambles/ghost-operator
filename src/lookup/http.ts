// The one place a lookup adapter touches the network (task 4). Adapters take an
// HttpFetcher as an argument, so tests pass a recorded-fixture fetcher and never
// reach a real API. Only this file's `realFetcher` calls the global fetch, and
// only the factory in src/lookup/index.ts hands it to an adapter, and only when
// the keys for that adapter are set.
//
// Every request has a timeout. Errors carry a kind but never the URL, a key or a
// response body, so a secret cannot leak into a log through an error message.

export interface HttpResponse {
  readonly status: number;
  json(): Promise<unknown>;
}

export interface HttpInit {
  readonly headers: Readonly<Record<string, string>>;
  readonly signal: AbortSignal;
}

export type HttpFetcher = (url: string, init: HttpInit) => Promise<HttpResponse>;

export const realFetcher: HttpFetcher = (url, init) => fetch(url, { headers: { ...init.headers }, signal: init.signal });

export type LookupErrorKind = 'timeout' | 'rate_limited' | 'auth' | 'http' | 'bad_response';

export class LookupError extends Error {
  readonly kind: LookupErrorKind;
  constructor(kind: LookupErrorKind) {
    super('lookup failed: ' + kind);
    this.name = 'LookupError';
    this.kind = kind;
  }
}

export const ADAPTER_TIMEOUT_MS = 3000;

// GET a URL, abort after timeoutMs, and return the parsed JSON body. Only HTTPS
// URLs are allowed. 429 and auth failures get their own kinds so callers can back off.
export async function getJson(
  fetcher: HttpFetcher,
  url: string,
  headers: Readonly<Record<string, string>>,
  timeoutMs: number = ADAPTER_TIMEOUT_MS,
): Promise<unknown> {
  if (!url.startsWith('https://')) throw new LookupError('http');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetcher(url, { headers, signal: controller.signal });
    if (res.status === 429) throw new LookupError('rate_limited');
    if (res.status === 401 || res.status === 403) throw new LookupError('auth');
    if (res.status < 200 || res.status >= 300) throw new LookupError('http');
    try {
      return await res.json();
    } catch {
      throw new LookupError('bad_response');
    }
  } catch (e) {
    if (e instanceof LookupError) throw e;
    if (controller.signal.aborted) throw new LookupError('timeout');
    throw new LookupError('http');
  } finally {
    clearTimeout(timer);
  }
}
