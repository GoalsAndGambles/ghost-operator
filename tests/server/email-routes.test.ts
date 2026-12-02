// Check an email (Requirement 31): the owner route and the demo sandbox route. Pasted text only, nothing stored.
import { afterEach, describe, expect, it } from 'vitest';
import { startServer, type StartedServer } from '../../src/server/index.js';
import { createOwnerStore } from '../../src/server/store.js';
import { emptyOwnerState } from '../../src/owner/state.js';
import { verifyLinkToken } from '../../src/owner/link-check.js';
import { DEMO_LINK_SECRET } from '../../src/server/demo-links.js';
import { renderEmailTab } from '../../src/web/owner/render-dashboard.js';

const SECRET = 'email-routes-secret-not-real-001';
const KEY = 'owner-key-fixture';
const NOW = 1_800_000_000_000;
const SESSION = 'b'.repeat(32);

let server: StartedServer | undefined;
afterEach(async () => {
  await server?.close();
  server = undefined;
});

async function boot() {
  const store = createOwnerStore();
  server = await startServer(0, { store, linkSecret: SECRET, ownerKey: KEY, now: () => NOW });
  return { store, base: 'http://127.0.0.1:' + server.port };
}
async function post(base: string, path: string, body: unknown, headers: Record<string, string> = { 'x-owner-key': KEY }) {
  const res = await fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
  return { status: res.status, json: (await res.json()) as Record<string, any> };
}

const SCAM = {
  from: 'Amazon Support <support@amazon-billing-help.com>',
  subject: 'Your account has been suspended',
  body: 'Verify your account within 24 hours at https://amazon-billing-help.com/verify or it will be closed. See invoice.zip attached.',
};

describe('POST /api/owner/email/review', () => {
  it('needs the owner key', async () => {
    const { base } = await boot();
    expect((await post(base, '/api/owner/email/review', SCAM, {})).status).toBe(401);
  });

  it('returns the red flags, the sender and every link as a guarded link, and stores nothing', async () => {
    const { base, store } = await boot();
    const r = await post(base, '/api/owner/email/review', SCAM);
    expect(r.status).toBe(200);
    const result = r.json['result'];
    expect(result.suspicious).toBe(true);
    const kinds = result.review.flags.map((f: { id: string }) => f.id.split(':')[0]);
    expect(kinds).toEqual(expect.arrayContaining(['display-brand', 'credentials', 'attachment']));
    expect(result.guardedLinks).toHaveLength(1);
    expect(result.guardedLinks[0].host).toBe('amazon-billing-help.com');
    expect(verifyLinkToken(result.guardedLinks[0].token, SECRET, NOW)).toMatchObject({ ok: true, url: 'https://amazon-billing-help.com/verify' });
    expect(JSON.stringify(result.guardedLinks)).not.toContain('/verify');
    expect(store.get()).toEqual(emptyOwnerState);
  });

  it('reads a reply-to only from pasted headers', async () => {
    const { base } = await boot();
    const r = await post(base, '/api/owner/email/review', {
      from: 'Title Co <closing@title-example.com>', subject: 'Wire instructions', body: 'Please wire the deposit.',
      headers: 'Reply-To: desk@elsewhere-example.top',
    });
    expect(r.json['result'].review.flags.map((f: { id: string }) => f.id)).toContain('reply-to');
  });

  it('refuses an empty paste, and has no links to guard in an ordinary email', async () => {
    const { base } = await boot();
    expect((await post(base, '/api/owner/email/review', { from: 'a@b.example.com', subject: '', body: '  ' })).status).toBe(400);
    const ok = await post(base, '/api/owner/email/review', { from: 'Carol <carol@mailbox-example.com>', subject: 'Party', body: 'Block party at noon.' });
    expect(ok.json['result'].suspicious).toBe(false);
    expect(ok.json['result'].guardedLinks).toEqual([]);
  });

  it('works in the demo sandbox with demo guarded links, and never reaches the real store', async () => {
    const { base, store } = await boot();
    const r = await post(base, '/api/demo/owner/email/review', SCAM, { 'x-demo-session': SESSION });
    expect(r.status).toBe(200);
    expect(verifyLinkToken(r.json['result'].guardedLinks[0].token, DEMO_LINK_SECRET, NOW).ok).toBe(true);
    expect(store.get()).toEqual(emptyOwnerState);
  });
});

describe('the Check an email tab', () => {
  it('has the four fields, says the mailbox is never touched and that forwarding is not built', () => {
    const html = renderEmailTab();
    for (const id of ['email-from', 'email-subject', 'email-body', 'email-headers']) expect(html).toContain('id="' + id + '"');
    const t = html.replace(/<[^>]+>/g, ' ');
    expect(t).toContain('does not read or change your mailbox');
    expect(t).toContain('not built');
  });
});
