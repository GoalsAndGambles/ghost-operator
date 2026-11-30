import { afterEach, describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { startServer, type StartedServer } from '../../src/server/index.js';
import { createExchange, createExchangeStore, seedSimulated } from '../../src/server/exchange.js';
import { createExchangeClient, createMcpServer, type ExchangeFetch } from '../../src/server/mcp.js';

const NOW = Date.parse('2026-11-29T12:00:00Z');
const PUBLISH_KEY = 'publish-key-fixture';

let started: StartedServer | undefined;
const closers: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const c of closers.splice(0)) await c();
  if (started !== undefined) await started.close();
  started = undefined;
});

async function connect(opts: { publishKey?: string; exchangePublishKey?: string } = {}) {
  const store = createExchangeStore();
  seedSimulated(store, NOW);
  const exchange = createExchange({ store, now: () => NOW, publishKey: opts.exchangePublishKey ?? PUBLISH_KEY });
  started = await startServer(0, { exchange, now: () => NOW });
  const base = 'http://127.0.0.1:' + String(started.port);
  const server = createMcpServer(createExchangeClient({ baseUrl: base, publishKey: opts.publishKey }));
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test-client', version: '0.0.1' });
  await Promise.all([server.connect(a), client.connect(b)]);
  closers.push(() => client.close());
  return { client, store };
}

function textOf(result: unknown): string {
  const c = (result as { content: { type: string; text: string }[] }).content;
  return c.map((x) => x.text).join('\n');
}

describe('Scam Exchange MCP server (17.5)', () => {
  it('lists the four tools, three of them read-only', async () => {
    const { client } = await connect();
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(['hotspots', 'lookup_number', 'publish_watchlist', 'recent_signals']);
    for (const t of tools) {
      expect(t.annotations?.readOnlyHint === true).toBe(t.name !== 'publish_watchlist');
    }
  });

  it('lookup_number returns the flag, install count and the simulated label', async () => {
    const { client } = await connect();
    const r = await client.callTool({ name: 'lookup_number', arguments: { number: '+14045550301' } });
    const body = JSON.parse(textOf(r)) as Record<string, unknown>;
    expect(body['flagged']).toBe(true);
    expect(body['installs']).toBe(5);
    expect(body['simulated']).toBe(true);
  });

  it('lookup_number reports a bad number as a tool error', async () => {
    const { client } = await connect();
    const r = await client.callTool({ name: 'lookup_number', arguments: { number: 'abcdefgh' } });
    expect(r.isError).toBe(true);
  });

  it('recent_signals returns only number, category, area code and simulated', async () => {
    const { client } = await connect();
    const r = await client.callTool({ name: 'recent_signals', arguments: { limit: 5 } });
    const list = (JSON.parse(textOf(r)) as { signals: Record<string, unknown>[] }).signals;
    expect(list).toHaveLength(5);
    for (const s of list) expect(Object.keys(s).sort()).toEqual(['areaCode', 'category', 'number', 'simulated']);
  });

  it('hotspots returns 7 and 28 day tables and the traceback note', async () => {
    const { client } = await connect();
    const r = await client.callTool({ name: 'hotspots', arguments: {} });
    const body = JSON.parse(textOf(r)) as { tables: { windowDays: number }[]; note: string };
    expect(body.tables.map((t) => t.windowDays)).toEqual([7, 28]);
    expect(body.note).toContain('carriers, the FCC and the FTC');
  });

  it('publish_watchlist works with the publish key and the list lands on the Exchange', async () => {
    const { client, store } = await connect({ publishKey: PUBLISH_KEY });
    const r = await client.callTool({ name: 'publish_watchlist', arguments: { numbers: [{ number: '+14155550100', reason: 'Medicare impostor pattern' }] } });
    expect(r.isError).not.toBe(true);
    expect(store.get().watch?.entries).toEqual([{ number: '+14155550100', reason: 'Medicare impostor pattern' }]);
  });

  it('publish_watchlist refuses with no key, and with a wrong key, and changes nothing', async () => {
    const none = await connect();
    const r1 = await none.client.callTool({ name: 'publish_watchlist', arguments: { numbers: [{ number: '+14155550100' }] } });
    expect(r1.isError).toBe(true);
    expect(none.store.get().watch).toBeNull();
    await none.client.close();
    await started?.close();
    started = undefined;
    const wrong = await connect({ publishKey: 'not-the-key' });
    const r2 = await wrong.client.callTool({ name: 'publish_watchlist', arguments: { numbers: [{ number: '+14155550100' }] } });
    expect(r2.isError).toBe(true);
    expect(textOf(r2)).not.toContain('not-the-key');
    expect(wrong.store.get().watch).toBeNull();
  });

  it('an unreachable Exchange gives a tool error, not a crash', async () => {
    const dead: ExchangeFetch = () => Promise.reject(new Error('down'));
    const server = createMcpServer(createExchangeClient({ baseUrl: 'http://127.0.0.1:9', fetcher: dead }));
    const [a, b] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: 'test-client', version: '0.0.1' });
    await Promise.all([server.connect(a), client.connect(b)]);
    closers.push(() => client.close());
    const r = await client.callTool({ name: 'hotspots', arguments: {} });
    expect(r.isError).toBe(true);
  });

  it('refuses a plain http Exchange URL that is not localhost', () => {
    expect(() => createExchangeClient({ baseUrl: 'http://exchange.example.test' })).toThrow();
  });

  it('runs over stdio as the README says (npm run mcp)', async () => {
    const store = createExchangeStore();
    seedSimulated(store, Date.now());
    started = await startServer(0, { exchange: createExchange({ store, now: Date.now }) });
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: ['node_modules/tsx/dist/cli.mjs', 'src/server/mcp-main.ts'],
      env: { PATH: process.env['PATH'] ?? '', EXCHANGE_URL: 'http://127.0.0.1:' + String(started.port) },
      stderr: 'ignore',
    });
    const client = new Client({ name: 'stdio-test', version: '0.0.1' });
    await client.connect(transport);
    closers.push(() => client.close());
    const { tools } = await client.listTools();
    expect(tools).toHaveLength(4);
    const r = await client.callTool({ name: 'lookup_number', arguments: { number: '+14045550301' } });
    expect((JSON.parse(textOf(r)) as { flagged: boolean }).flagged).toBe(true);
  }, 30_000);
});
