// Test helpers for the voice webhooks (task 5). No real call and no real Twilio
// request is made. A "phone" posts signed requests to a real server on
// localhost, signing them the way Twilio does (computeTwilioSignature over the
// full URL plus the sorted form fields). The REST adapter that moves live calls
// is the real one (createTwilioRest), given a fetcher that only records.

import { request } from 'node:http';
import { startServer, type AppOptions, type StartedServer } from '../../src/server/index.js';
import { createCapTracker, type CapTracker } from '../../src/server/caps.js';
import { computeTwilioSignature } from '../../src/server/twilio-signature.js';
import { createTwilioRest, type RestFetcher } from '../../src/telephony/rest.js';
import { createAlerter, createRecorderProvider, type RecorderProvider } from '../../src/owner/alerts.js';
import { addAccessCode, addToList } from '../../src/owner/lists.js';
import { createOwnerStore, type OwnerStore } from '../../src/server/store.js';
import { createLookupsFromEnv } from '../../src/lookup/index.js';

export const TOKEN = 'voice-test-auth-token';
export const BASE = 'https://ghost.example.test';
export const OWNER = '+14045550111';
export const GHOST = '+14045550199';
export const ACCOUNT_SID = 'ACtestaccount0000000000000000000000';
export const LINK_SECRET = 'link-secret-for-tests-0123456789';
export const START = Date.parse('2026-11-30T15:00:00Z');

// --- A tiny TwiML reader ---

export interface Node {
  readonly name: string;
  readonly attrs: Readonly<Record<string, string>>;
  readonly children: readonly Node[];
  readonly text: string;
}

function unescapeXml(s: string): string {
  return s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
}

export function parseTwiml(xml: string): Node {
  const body = xml.replace(/^<\?xml[^>]*\?>/, '');
  const tokens = body.match(/<[^>]+>|[^<]+/g) ?? [];
  const root: { name: string; attrs: Record<string, string>; children: Node[]; text: string } = { name: '#root', attrs: {}, children: [], text: '' };
  const stack = [root];
  for (const tok of tokens) {
    const top = stack[stack.length - 1];
    if (top === undefined) throw new Error('bad twiml');
    if (tok.startsWith('</')) {
      stack.pop();
    } else if (tok.startsWith('<')) {
      const m = /^<([A-Za-z]+)([^>]*?)(\/?)>$/.exec(tok);
      if (m === null) throw new Error('bad tag ' + tok);
      const attrs: Record<string, string> = {};
      for (const a of (m[2] ?? '').matchAll(/([A-Za-z]+)="([^"]*)"/g)) attrs[a[1] ?? ''] = unescapeXml(a[2] ?? '');
      const node = { name: m[1] ?? '', attrs, children: [] as Node[], text: '' };
      top.children.push(node);
      if (m[3] !== '/') stack.push(node);
    } else {
      top.text += unescapeXml(tok);
    }
  }
  const response = root.children[0];
  if (response === undefined || response.name !== 'Response') throw new Error('not a Response document');
  return response;
}

export const verbs = (xml: string): string[] => parseTwiml(xml).children.map((c) => c.name);
export function find(xml: string, name: string): Node[] {
  const out: Node[] = [];
  const walk = (n: Node): void => {
    for (const c of n.children) {
      if (c.name === name) out.push(c);
      walk(c);
    }
  };
  walk(parseTwiml(xml));
  return out;
}
export const spoken = (xml: string): string[] => find(xml, 'Say').map((n) => n.text);
export function callIdOf(xml: string): string {
  const m = /callId=(c[0-9a-f]{16})/.exec(xml);
  if (m === null || m[1] === undefined) throw new Error('no callId in twiml');
  return m[1];
}

// --- The server and the phone ---

export interface RestCall {
  readonly url: string;
  readonly form: Readonly<Record<string, string>>;
  readonly headers: Readonly<Record<string, string>>;
}

export interface Harness {
  readonly server: StartedServer;
  readonly store: OwnerStore;
  readonly clock: { now: number };
  readonly restCalls: RestCall[];
  readonly restFail: { value: boolean };
  readonly alerts: RecorderProvider;
  readonly caps: CapTracker;
  // The 45 second timer is manual in tests: ire() runs every timer that is still scheduled.
  readonly timers: ManualTimers;
  close(): Promise<void>;
}

export interface ManualTimers {
  readonly scheduled: { ms: number; fn: () => void; cancelled: boolean }[];
  schedule(ms: number, fn: () => void): () => void;
  // Run the timers that were not cancelled, oldest first.
  fire(): Promise<void>;
}

export function createManualTimers(): ManualTimers {
  const scheduled: { ms: number; fn: () => void; cancelled: boolean }[] = [];
  return {
    scheduled,
    schedule(ms, fn) {
      const t = { ms, fn, cancelled: false };
      scheduled.push(t);
      return () => {
        t.cancelled = true;
      };
    },
    async fire() {
      for (const t of scheduled) if (!t.cancelled) t.fn();
      await new Promise((r) => setTimeout(r, 20));
    },
  };
}

export interface HarnessOptions extends Partial<AppOptions> {
  readonly allow?: readonly string[];
  readonly block?: readonly string[];
  readonly codes?: readonly { name: string; value: string }[];
  readonly noRest?: boolean;
}

export async function startHarness(opts: HarnessOptions = {}): Promise<Harness> {
  const store = createOwnerStore();
  let state = store.get();
  for (const n of opts.allow ?? []) {
    const r = addToList(state, 'allow', n);
    if (r.ok) state = r.state;
  }
  for (const n of opts.block ?? []) {
    const r = addToList(state, 'block', n);
    if (r.ok) state = r.state;
  }
  for (const c of opts.codes ?? []) {
    const r = addAccessCode(state, c, START);
    if (r.ok) state = r.state;
  }
  store.set(state);

  const clock = { now: START };
  const restCalls: RestCall[] = [];
  const restFail = { value: false };
  const fetcher: RestFetcher = async (url, init) => {
    restCalls.push({ url, form: Object.fromEntries(new URLSearchParams(init.body)), headers: init.headers });
    return { status: restFail.value ? 500 : 201 };
  };
  const alerts = createRecorderProvider('email');
  const caps = opts.caps ?? createCapTracker();
  const timers = createManualTimers();
  const server = await startServer(0, {
    store,
    linkSecret: LINK_SECRET,
    ownerKey: 'owner-key-fixture',
    now: () => clock.now,
    twilioAuthToken: TOKEN,
    publicBaseUrl: BASE,
    ghostNumber: GHOST,
    lookups: createLookupsFromEnv({}),
    alerter: createAlerter({ email: alerts }),
    caps,
    schedule: timers.schedule,
    stallBank: stallBankFor(),
    rest: opts.noRest === true ? undefined : createTwilioRest({ accountSid: ACCOUNT_SID, authToken: TOKEN, fetcher }),
    telephony: { ownerNumber: OWNER },
    ...opts,
  });
  return { server, store, clock, restCalls, restFail, alerts, caps, timers, close: server.close };
}

export interface Reply {
  readonly status: number;
  readonly text: string;
  readonly type: string;
}

export function post(
  port: number,
  pathAndQuery: string,
  fields: Readonly<Record<string, string>>,
  opts: { token?: string; signature?: string | null; method?: string; signFields?: Readonly<Record<string, string>> } = {},
): Promise<Reply> {
  const data = new URLSearchParams(fields).toString();
  const signature =
    opts.signature === undefined ? computeTwilioSignature(opts.token ?? TOKEN, BASE + pathAndQuery, opts.signFields ?? fields) : opts.signature;
  return new Promise((resolve, reject) => {
    const req = request(
      {
        host: '127.0.0.1',
        port,
        method: opts.method ?? 'POST',
        path: pathAndQuery,
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          'content-length': Buffer.byteLength(data),
          ...(signature === null ? {} : { 'x-twilio-signature': signature }),
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => resolve({ status: res.statusCode ?? 0, text: Buffer.concat(chunks).toString('utf8'), type: String(res.headers['content-type'] ?? '') }));
      },
    );
    req.on('error', reject);
    req.write(data);
    req.end();
  });
}

let sidCounter = 0;
export const nextSid = (): string => 'CA' + String(++sidCounter).padStart(32, '0');

// One simulated caller. It keeps the call id and posts the way Twilio does.
export class Phone {
  callId = '';
  readonly callSid = nextSid();
  last = '';
  constructor(
    readonly h: Harness,
    readonly from: string,
    readonly extra: Readonly<Record<string, string>> = {},
  ) {}

  async ring(extraFields: Readonly<Record<string, string>> = {}): Promise<string> {
    const r = await post(this.h.server.port, '/voice/incoming', {
      CallSid: this.callSid,
      From: this.from,
      To: GHOST,
      ...this.extra,
      ...extraFields,
    });
    if (r.status !== 200) throw new Error('incoming answered ' + String(r.status));
    this.last = r.text;
    const m = /callId=(c[0-9a-f]{16})/.exec(r.text);
    if (m?.[1] !== undefined) this.callId = m[1];
    return r.text;
  }

  // Post to a route with this call's id. Fields are what Twilio would add (Digits, SpeechResult...).
  async step(route: string, fields: Readonly<Record<string, string>> = {}, query: Readonly<Record<string, string>> = {}): Promise<string> {
    const qs = new URLSearchParams({ callId: this.callId, ...query }).toString();
    const r = await post(this.h.server.port, '/voice/' + route + '?' + qs, { CallSid: this.callSid, From: this.from, ...fields });
    if (r.status !== 200) throw new Error(route + ' answered ' + String(r.status));
    this.last = r.text;
    return r.text;
  }

  digits(d: string): Promise<string> {
    return this.step('code', { Digits: d });
  }
  speech(t: string): Promise<string> {
    return this.step('code', { SpeechResult: t });
  }
}

// --- Driving the screening interview ---

import { defaultBank } from '../../src/engine/index.js';
import type { Slot } from '../../src/engine/index.js';

export function slotOfQuestion(text: string): Slot | undefined {
  return defaultBank.questions.find((q) => text.endsWith(q.text))?.slot;
}

export interface InterviewRun {
  readonly final: string;
  // Each question the caller heard, in order, including the repeated ones.
  readonly questions: readonly string[];
  readonly xmls: readonly string[];
}

// Ring, say a name at the first prompt, then answer each question from `answers`
// (by slot; a missing slot is silence) until the call leaves the interview.
export async function runInterview(
  phone: Phone,
  answers: Partial<Record<Slot, string>>,
  name = 'Dana from the pharmacy',
): Promise<InterviewRun> {
  const questions: string[] = [];
  const xmls: string[] = [];
  await phone.ring();
  let xml = await phone.speech(name);
  for (let i = 0; i < 30; i += 1) {
    xmls.push(xml);
    const g = find(xml, 'Gather').find((n) => (n.attrs['action'] ?? '').includes('/voice/answer'));
    if (g === undefined) return { final: xml, questions, xmls };
    const q = g.children[0]?.text ?? '';
    questions.push(q);
    const slot = slotOfQuestion(q);
    const said = slot === undefined ? undefined : answers[slot];
    xml = said === undefined || said === '' ? await phone.step('answer', {}, { silent: '1' }) : await phone.step('answer', { SpeechResult: said });
  }
  throw new Error('the interview did not end');
}

// --- The owner's decision from the review card ---

import { signReviewToken } from '../../src/owner/links.js';

export function ownerDecide(h: Harness, callId: string, action: string): Promise<Reply> {
  const token = signReviewToken(callId, LINK_SECRET, h.clock.now);
  const data = JSON.stringify({ action });
  return new Promise((resolve, reject) => {
    const req = request(
      {
        host: '127.0.0.1',
        port: h.server.port,
        method: 'POST',
        path: '/api/review/decision',
        headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data), authorization: 'Bearer ' + token },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => resolve({ status: res.statusCode ?? 0, text: Buffer.concat(chunks).toString('utf8'), type: String(res.headers['content-type'] ?? '') }));
      },
    );
    req.on('error', reject);
    req.write(data);
    req.end();
  });
}

import { loadStallBank } from '../../src/decoy/stall-load.js';
function stallBankFor() {
  const r = loadStallBank();
  if (!r.ok) throw new Error(r.error);
  return r.bank;
}
