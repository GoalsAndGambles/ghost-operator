// Small HTTP helpers shared by the route modules.

import type { IncomingMessage, ServerResponse } from 'node:http';
import { timingSafeEqual } from 'node:crypto';

export const MAX_BODY_BYTES = 16 * 1024;

export function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  });
  res.end(JSON.stringify(body));
}

export type BodyResult =
  | { readonly ok: true; readonly value: Record<string, unknown> }
  | { readonly ok: false; readonly status: 400 | 413; readonly error: string };

// Read a small JSON object body. Larger bodies are refused so a public route
// cannot be used to push big payloads at the server.
export function readJsonBody(req: IncomingMessage): Promise<BodyResult> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let done = false;
    const finish = (r: BodyResult): void => {
      if (!done) {
        done = true;
        resolve(r);
      }
    };
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        finish({ ok: false, status: 413, error: 'body too large' });
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (size === 0) return finish({ ok: true, value: {} });
      try {
        const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
          return finish({ ok: false, status: 400, error: 'body must be a JSON object' });
        }
        finish({ ok: true, value: parsed as Record<string, unknown> });
      } catch {
        finish({ ok: false, status: 400, error: 'body is not valid JSON' });
      }
    });
    req.on('error', () => finish({ ok: false, status: 400, error: 'could not read body' }));
  });
}

export function bearerToken(req: IncomingMessage): string | undefined {
  const h = req.headers['authorization'];
  if (typeof h !== 'string') return undefined;
  const m = /^Bearer ([A-Za-z0-9._-]+)$/.exec(h);
  return m?.[1];
}

export function clientKey(req: IncomingMessage): string {
  return req.socket.remoteAddress ?? 'unknown';
}

export function keyMatches(given: string | undefined, expected: string | undefined): boolean {
  if (given === undefined || expected === undefined || expected.length === 0) return false;
  const a = Buffer.from(given, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  // Compare fixed-size digests of equal length so the length does not leak.
  const pad = (buf: Buffer): Buffer => {
    const out = Buffer.alloc(256);
    buf.copy(out, 0, 0, Math.min(buf.length, 256));
    return out;
  };
  const same = timingSafeEqual(pad(a), pad(b));
  return same && a.length === b.length;
}

export type FormResult =
  | { readonly ok: true; readonly fields: Record<string, string> }
  | { readonly ok: false; readonly status: 400 | 413; readonly error: string };

// Read a small form-encoded body (what Twilio webhooks send). The same size
// limit applies. Repeated names keep the last value.
export function readFormBody(req: IncomingMessage): Promise<FormResult> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let done = false;
    const finish = (r: FormResult): void => {
      if (!done) {
        done = true;
        resolve(r);
      }
    };
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        finish({ ok: false, status: 413, error: 'body too large' });
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const fields: Record<string, string> = {};
      for (const [k, v] of new URLSearchParams(Buffer.concat(chunks).toString('utf8'))) fields[k] = v;
      finish({ ok: true, fields });
    });
    req.on('error', () => finish({ ok: false, status: 400, error: 'could not read body' }));
  });
}
export type RawBodyResult =
  | { readonly ok: true; readonly bytes: Uint8Array }
  | { readonly ok: false; readonly status: 400 | 413; readonly error: string };

// Read a binary body up to maxBytes. A larger body is refused and the request is dropped.
export function readRawBody(req: IncomingMessage, maxBytes: number): Promise<RawBodyResult> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let done = false;
    const finish = (r: RawBodyResult): void => {
      if (!done) {
        done = true;
        resolve(r);
      }
    };
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > maxBytes) {
        // Answer first, so the sender sees the 413 and not a dropped connection.
        // Keep discarding for a little, then hang up on a sender that does not stop.
        finish({ ok: false, status: 413, error: 'That recording is too large.' });
        if (size > maxBytes * 8) req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => finish({ ok: true, bytes: new Uint8Array(Buffer.concat(chunks)) }));
    req.on('error', () => finish({ ok: false, status: 400, error: 'could not read body' }));
  });
}
