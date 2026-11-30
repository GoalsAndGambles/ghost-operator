import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { HttpFetcher, HttpInit } from '../../src/lookup/http.js';

export function fixture(name: string): unknown {
  return JSON.parse(readFileSync(fileURLToPath(new URL('../fixtures/lookup/' + name, import.meta.url)), 'utf8')) as unknown;
}

export interface RecordedCall {
  readonly url: string;
  readonly headers: Readonly<Record<string, string>>;
}

export type Reply = { readonly status: number; readonly body?: unknown } | 'hang' | 'throw';

// A fetcher that answers from fixtures and records every call. 'hang' never
// answers until the adapter's timeout aborts it. Nothing here touches the network.
export function fixtureFetcher(reply: (url: string, n: number) => Reply): { fetcher: HttpFetcher; calls: RecordedCall[] } {
  const calls: RecordedCall[] = [];
  const fetcher: HttpFetcher = (url: string, init: HttpInit) => {
    calls.push({ url, headers: init.headers });
    const r = reply(url, calls.length);
    if (r === 'throw') return Promise.reject(new Error('network down'));
    if (r === 'hang') {
      return new Promise((_resolve, reject) => {
        init.signal.addEventListener('abort', () => reject(new Error('aborted')));
      });
    }
    return Promise.resolve({ status: r.status, json: () => Promise.resolve(r.body) });
  };
  return { fetcher, calls };
}
