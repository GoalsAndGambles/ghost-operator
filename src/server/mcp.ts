// MCP server for the Scam Exchange (Requirement 17.5). It exposes three
// read-only tools (lookup_number, recent_signals, hotspots) and one key-limited
// tool (publish_watchlist). It talks to a running Exchange over HTTP, so a
// Scam Watch agent can sit anywhere. Reads follow the Exchange's sharing limits:
// number, category and area code. Publishing needs EXCHANGE_PUBLISH_KEY, and
// the Exchange checks that key again, so the tool being listed grants nothing.

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';

export type ExchangeFetch = (url: string, init: { method: string; headers: Record<string, string>; body?: string; signal: AbortSignal }) => Promise<{ status: number; json(): Promise<unknown> }>;

export interface ExchangeClientOptions {
  readonly baseUrl: string;
  // Only needed for publish_watchlist. Never printed or logged.
  readonly publishKey?: string;
  readonly fetcher?: ExchangeFetch;
  readonly timeoutMs?: number;
}

export interface ExchangeReply {
  readonly status: number;
  readonly body: unknown;
}

export interface ExchangeClient {
  get(path: string): Promise<ExchangeReply>;
  publish(body: unknown): Promise<ExchangeReply>;
  readonly canPublish: boolean;
}

const defaultFetch: ExchangeFetch = (url, init) => fetch(url, init);

export function createExchangeClient(options: ExchangeClientOptions): ExchangeClient {
  const base = new URL(options.baseUrl);
  const local = base.hostname === 'localhost' || base.hostname === '127.0.0.1';
  if (base.protocol !== 'https:' && !local) throw new Error('EXCHANGE_URL must be https (http is allowed only for localhost).');
  const root = base.origin;
  const fetcher = options.fetcher ?? defaultFetch;
  const timeoutMs = options.timeoutMs ?? 5000;

  async function send(method: string, path: string, headers: Record<string, string>, body?: string): Promise<ExchangeReply> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetcher(root + path, { method, headers: { accept: 'application/json', ...headers }, body, signal: controller.signal });
      const json: unknown = await res.json().catch(() => ({}));
      return { status: res.status, body: json };
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    canPublish: options.publishKey !== undefined && options.publishKey.length > 0,
    get: (path) => send('GET', path, {}),
    publish: (body) =>
      send('POST', '/exchange/watchlist', { 'content-type': 'application/json', authorization: 'Bearer ' + (options.publishKey ?? '') }, JSON.stringify(body)),
  };
}

type ToolResult = { content: { type: 'text'; text: string }[]; isError?: boolean };

function ok(body: unknown): ToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(body, null, 2) }] };
}

function fail(message: string): ToolResult {
  return { content: [{ type: 'text', text: message }], isError: true };
}

function errorText(reply: ExchangeReply): string {
  const b = reply.body;
  const msg = typeof b === 'object' && b !== null && typeof (b as Record<string, unknown>)['error'] === 'string' ? String((b as Record<string, unknown>)['error']) : 'the Exchange answered ' + String(reply.status);
  return msg;
}

async function guarded(run: () => Promise<ToolResult>): Promise<ToolResult> {
  try {
    return await run();
  } catch {
    return fail('The Scam Exchange could not be reached.');
  }
}

export const MCP_SERVER_NAME = 'ghost-operator-scam-exchange';

export function createMcpServer(client: ExchangeClient): McpServer {
  const server = new McpServer({ name: MCP_SERVER_NAME, version: '0.1.0' });

  server.registerTool(
    'lookup_number',
    {
      title: 'Look up a number',
      description:
        'Ask the Scam Exchange about one phone number. Returns whether it is network flagged (reported by 3 or more different installs in 14 days), the install count, top categories and the area code the number was issued in. Reports are unverified. Data marked simulated is demo data.',
      inputSchema: { number: z.string().min(7).max(20).describe('A US number, for example +14045550100') },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    ({ number }) =>
      guarded(async () => {
        const r = await client.get('/exchange/numbers/' + encodeURIComponent(number));
        return r.status === 200 ? ok(r.body) : fail(errorText(r));
      }),
  );

  server.registerTool(
    'recent_signals',
    {
      title: 'Recent signals',
      description:
        'List recent screened-out callers reported to the Exchange in the last 14 days. Each item has only the number, the category and the area code the number was issued in, plus a simulated label.',
      inputSchema: { limit: z.number().int().min(1).max(200).optional().describe('How many to return, default 50') },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    ({ limit }) =>
      guarded(async () => {
        const r = await client.get('/exchange/signals/recent' + (limit === undefined ? '' : '?limit=' + String(limit)));
        return r.status === 200 ? ok(r.body) : fail(errorText(r));
      }),
  );

  server.registerTool(
    'hotspots',
    {
      title: 'Hotspots',
      description:
        'Hotspot tables for the last 7 and 28 days by issued area code, carrier, line type, scam category and hour of day, with the caller ID failure rate. Locations are numbers issued in an area code, not where a caller is. Tracing a call to its source is done by carriers, the FCC and the FTC.',
      inputSchema: {},
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    () =>
      guarded(async () => {
        const r = await client.get('/exchange/hotspots');
        return r.status === 200 ? ok(r.body) : fail(errorText(r));
      }),
  );

  server.registerTool(
    'publish_watchlist',
    {
      title: 'Publish the watch list',
      description:
        'Replace the Scam Watch watch list on the Exchange. Only the Scam Watch agent may use this: it needs EXCHANGE_PUBLISH_KEY. The list is one more signal for the decision engine and never blocks a number on its own.',
      inputSchema: {
        numbers: z
          .array(z.object({ number: z.string().min(7).max(20), reason: z.string().max(120).optional() }))
          .max(5000)
          .describe('Numbers with a short reason each'),
      },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    ({ numbers }) =>
      guarded(async () => {
        if (!client.canPublish) return fail('Publishing is off for this connection. Set EXCHANGE_PUBLISH_KEY for the Scam Watch agent.');
        const r = await client.publish({ generatedAt: new Date().toISOString(), numbers });
        return r.status === 200 ? ok(r.body) : fail(errorText(r));
      }),
  );

  return server;
}
