import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ServerResponse } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { serveStatic } from '../../src/server/index.js';

interface Captured { status: number; headers: Record<string, string>; body: Buffer | undefined }

function fakeRes(): { res: ServerResponse; out: Captured } {
  const out: Captured = { status: 0, headers: {}, body: undefined };
  const res = {
    writeHead(status: number, headers: Record<string, string>) { out.status = status; out.headers = headers; return res; },
    end(body?: Buffer) { out.body = body; },
  } as unknown as ServerResponse;
  return { res, out };
}

let dir = '';
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'go-static-'));
  mkdirSync(join(dir, 'icons'));
  writeFileSync(join(dir, 'icons', 'icon-32.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  writeFileSync(join(dir, 'manifest.webmanifest'), '{"name":"x"}');
  writeFileSync(join(dir, 'index.html'), '<p>hi</p>');
  writeFileSync(join(dir, 'notes.txt'), 'x');
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe('serveStatic icon and manifest types', () => {
  it('serves a .png as image/png with the security headers', () => {
    const { res, out } = fakeRes();
    expect(serveStatic(dir, '/icons/icon-32.png', res)).toBe(true);
    expect(out.status).toBe(200);
    expect(out.headers['content-type']).toBe('image/png');
    expect(out.headers['x-content-type-options']).toBe('nosniff');
    expect(out.body?.length).toBe(4);
  });

  it('serves a .webmanifest as application/manifest+json', () => {
    const { res, out } = fakeRes();
    expect(serveStatic(dir, '/manifest.webmanifest', res)).toBe(true);
    expect(out.headers['content-type']).toBe('application/manifest+json');
  });

  it('still refuses unknown types and path traversal', () => {
    for (const p of ['/notes.txt', '/../package.json', '/%2e%2e/package.json', '/icons/../../package.json']) {
      const { res } = fakeRes();
      expect(serveStatic(dir, p, res), p).toBe(false);
    }
  });
});
