import fc from 'fast-check';
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { startServer, type StartedServer } from '../../src/server/index.js';
import { createOwnerStore } from '../../src/server/store.js';
import { addCall, decideCall, emptyOwnerState } from '../../src/owner/state.js';
import { decisionLog } from '../../src/owner/lists.js';
import { markReportFiled } from '../../src/owner/reports.js';
import { buildReport } from '../../src/report/draft.js';
import { renderReportPanel } from '../../src/web/owner/render-report.js';
import { renderLog } from '../../src/web/owner/render-dashboard.js';
import { NOW, makeCall } from '../helpers/owner-fixtures.js';

const scam = { stated: { text: 'x', pressure: ['gift cards'] } };
const scamCall = (id = 'scam-1') => makeCall({ id, transcript: [{ speaker: 'caller', text: 'Buy <b>gift cards</b> now' }] }, scam);

describe('markReportFiled', () => {
  it('records the owner saying they filed, and the first mark wins', () => {
    const s0 = addCall(emptyOwnerState, scamCall());
    const a = markReportFiled(s0, 'scam-1', 'ftc', NOW + 5);
    expect(a.ok && a.state.reportsFiled['scam-1']).toEqual({ ftc: NOW + 5 });
    if (!a.ok) throw new Error('unexpected');
    const b = markReportFiled(a.state, 'scam-1', 'ftc', NOW + 99);
    expect(b.ok && b.state.reportsFiled['scam-1']).toEqual({ ftc: NOW + 5 });
    const c = markReportFiled(a.state, 'scam-1', 'dnc', NOW + 7);
    expect(c.ok && c.state.reportsFiled['scam-1']).toEqual({ ftc: NOW + 5, dnc: NOW + 7 });
  });

  it('refuses unknown, simulated and non-reportable calls', () => {
    const s = addCall(addCall(emptyOwnerState, scamCall()), makeCall({ id: 'plain' }));
    expect(markReportFiled(s, 'nope', 'ftc', NOW)).toEqual({ ok: false, reason: 'not_found' });
    expect(markReportFiled(s, 'plain', 'ftc', NOW)).toEqual({ ok: false, reason: 'not_reportable' });
    const sim = { ...emptyOwnerState, calls: { sim: { ...scamCall('sim'), simulated: true } } };
    expect(markReportFiled(sim, 'sim', 'ftc', NOW)).toEqual({ ok: false, reason: 'simulated' });
  });

  it('property: marking never changes the call or its decision', () => {
    fc.assert(
      fc.property(fc.constantFrom('ftc', 'dnc') as fc.Arbitrary<'ftc' | 'dnc'>, fc.integer({ min: 0, max: 1e12 }), (kind, at) => {
        const s0 = addCall(emptyOwnerState, scamCall());
        const d = decideCall(s0, 'scam-1', 'block', NOW, 'owner');
        if (!d.ok) throw new Error('unexpected');
        const r = markReportFiled(d.state, 'scam-1', kind, at);
        expect(r.ok && r.state.calls).toEqual(d.state.calls);
      }),
    );
  });
});

describe('report panel HTML', () => {
  const draft = buildReport(scamCall(), 'UTC');

  it('says report ready, tap to file, links only to the official pages in a new tab', () => {
    const html = renderReportPanel(draft, {}, { allowMarkFiled: true });
    expect(html).toContain('Report ready, tap to file');
    expect(html).toContain('href="https://reportfraud.ftc.gov"');
    expect(html).toContain('href="https://donotcall.gov"');
    expect(html.match(/target="_blank" rel="noopener noreferrer"/g)?.length).toBe(4);
    const hrefs = [...html.matchAll(/href="([^"]*)"/g)].map((m) => m[1]);
    expect(hrefs).toEqual([
      'https://reportfraud.ftc.gov',
      'https://donotcall.gov',
      'https://consumercomplaints.fcc.gov',
      'https://www.texasattorneygeneral.gov/consumer-protection/file-consumer-complaint',
    ]);
    expect(html).toContain('I filed this report myself');
    expect(html).not.toMatch(/automatically|submitted for you|has been filed|we filed/i);
  });

  it('offers FCC, Texas AG and 7726 always, and FBI IC3 only when the owner ticks that they lost money', () => {
    const plain = renderReportPanel(draft, {}, { allowMarkFiled: true });
    expect(plain).not.toContain('ic3.gov');
    expect(plain).toContain('I lost money or personal information');
    expect(plain).toContain('7726');
    const lost = renderReportPanel(draft, {}, { allowMarkFiled: true, lostMoney: true });
    expect(lost).toContain('href="https://www.ic3.gov"');
    expect(lost).toContain(' checked');
    expect(lost.match(/target="_blank" rel="noopener noreferrer"/g)?.length).toBe(5);
    expect(lost.match(/Opens the official page, you submit it\./g)?.length).toBe(5);
    expect(lost).not.toMatch(/automatically|submitted for you|has been filed|we filed/i);
  });

  it('the extra pages carry the same copy-ready text and cannot be marked filed', () => {
    for (const k of ['fcc', 'ic3', 'txag'] as const) {
      expect(draft[k].text).toContain('Phone number that called: ' + draft.number);
      expect(draft[k].text).toContain(draft.summary);
      expect(draft[k].text).not.toMatch(/[\u2014\u2013]/);
    }
    const html = renderReportPanel(draft, {}, { allowMarkFiled: true, lostMoney: true });
    expect(html.match(/data-mark-filed=/g)?.length).toBe(2);
  });

  it('a simulated draft links to none of the extra pages', () => {
    const html = renderReportPanel(buildReport({ ...scamCall(), simulated: true }), {}, { allowMarkFiled: false, lostMoney: true });
    expect(html).not.toContain('href="https://');
  });

  it('escapes the caller\'s words so a link or tag in them is plain text', () => {
    const html = renderReportPanel(draft, {}, { allowMarkFiled: true });
    expect(html).not.toContain('<b>gift');
    expect(html).toContain('&lt;b&gt;gift');
  });

  it('after marking, shows the owner\'s own record and no mark button', () => {
    const html = renderReportPanel(draft, { ftc: NOW }, { allowMarkFiled: true });
    expect(html).toContain('You marked this report as filed on');
    expect(html).toContain('Ghost Operator did not file anything');
    expect(html.match(/data-mark-filed=/g)?.length).toBe(1);
  });

  it('a simulated draft is labeled and has no mark button', () => {
    const html = renderReportPanel(buildReport({ ...scamCall(), simulated: true }), {}, { allowMarkFiled: false });
    expect(html).toContain('Simulated.');
    expect(html).not.toContain('data-mark-filed');
  });

  it('the log offers the report button only for reportable calls', () => {
    let s = addCall(addCall(emptyOwnerState, scamCall()), makeCall({ id: 'plain' }));
    for (const id of ['scam-1', 'plain']) {
      const d = decideCall(s, id, 'block', NOW);
      if (d.ok) s = d.state;
    }
    const html = renderLog(decisionLog(s));
    expect(html.match(/data-open-report=/g)?.length).toBe(1);
    expect(html).toContain('data-open-report="scam-1"');
  });

  it('the client never calls a filing endpoint other than the mark route', () => {
    const src = readFileSync(new URL('../../src/web/owner/dashboard.ts', import.meta.url), 'utf8');
    const reportSrc = readFileSync(new URL('../../src/web/owner/render-report.ts', import.meta.url), 'utf8');
    expect(reportSrc).not.toMatch(/fetch\s*\(|XMLHttpRequest|sendBeacon/);
    expect(src).not.toMatch(/ftc\.gov|donotcall\.gov/);
  });
});

const KEY = 'owner-key-for-tests-only';
let running: StartedServer | undefined;
afterEach(async () => {
  if (running) await running.close();
  running = undefined;
});

describe('report routes', () => {
  async function boot() {
    const store = createOwnerStore();
    store.set(addCall(addCall(emptyOwnerState, scamCall()), makeCall({ id: 'plain' })));
    running = await startServer(0, { store, linkSecret: 'test-secret-not-a-real-one-0001', ownerKey: KEY, now: () => NOW + 1000 });
    return { base: 'http://localhost:' + running.port, store };
  }
  const h = { 'x-owner-key': KEY, 'content-type': 'application/json' };

  it('needs the owner key', async () => {
    const { base } = await boot();
    expect((await fetch(base + '/api/owner/report?id=scam-1')).status).toBe(401);
    expect((await fetch(base + '/api/owner/report/filed', { method: 'POST', body: '{}' })).status).toBe(401);
  });

  it('returns a draft, 404s a call with nothing to report, and records the owner\'s mark', async () => {
    const { base, store } = await boot();
    const ok = await fetch(base + '/api/owner/report?id=scam-1&tz=America/New_York', { headers: h });
    const j = (await ok.json()) as { draft: { ftc: { url: string; text: string }; timeZone: string }; filed: object };
    expect(j.draft.ftc.url).toBe('https://reportfraud.ftc.gov');
    expect(j.draft.timeZone).toBe('America/New_York');
    expect(j.filed).toEqual({});
    expect((await fetch(base + '/api/owner/report?id=plain', { headers: h })).status).toBe(404);

    const bad = await fetch(base + '/api/owner/report/filed', { method: 'POST', headers: h, body: JSON.stringify({ id: 'scam-1', kind: 'email' }) });
    expect(bad.status).toBe(400);
    const mark = await fetch(base + '/api/owner/report/filed', { method: 'POST', headers: h, body: JSON.stringify({ id: 'scam-1', kind: 'dnc' }) });
    expect(mark.status).toBe(200);
    expect(store.get().reportsFiled['scam-1']?.dnc).toBe(NOW + 1000);
    const again = (await (await fetch(base + '/api/owner/report?id=scam-1', { headers: h })).json()) as { filed: { dnc?: number } };
    expect(again.filed.dnc).toBe(NOW + 1000);
    const noPlain = await fetch(base + '/api/owner/report/filed', { method: 'POST', headers: h, body: JSON.stringify({ id: 'plain', kind: 'ftc' }) });
    expect(noPlain.status).toBe(400);
  });
});
