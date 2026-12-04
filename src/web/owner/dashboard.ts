// Owner dashboard client: decision log, lists, callbacks and access codes. The
// owner key is typed in and kept only in sessionStorage for this tab.
import type { ReviewCard } from '../../owner/card.js';
import { escapeHtml, renderReviewCard } from './render.js';
import { mountReportPanel } from './render-report.js';
import type { ReportDraft, ReportKind } from '../../report/draft.js';
import { renderCallbacks, renderCodeList, renderCodes, renderOneTime, type OneTimeShown, renderEmailTab, renderLists, renderLog, renderPasteResult, renderSettings, renderTexts, type DashboardData } from './render-dashboard.js';
import { renderChecklist, renderFullFrame, renderLinksTabFull, renderMonthTab, renderOverview } from './render-full.js';
import { renderBlocked, renderFamily, renderHelp, renderIncoming, renderProfile, renderSimpleFrame, renderSimpleHome, type SimplePage } from './render-simple.js';
import type { SwitchNote } from './render-switches.js';
import type { PeriodKey } from '../../owner/desk-stats.js';
import type { BooleanSettingKey, DeskView } from '../../owner/settings.js';
import { chooseView, deviceTab, deviceTextSize, deviceView, saveDeviceTab, saveDeviceView, saveTextSize, type TextSize } from './view-pref.js';
import './desk.css';
import type { PasteReview } from '../../owner/texts.js';
import { mountVoice } from './voice.js';
import { wireGuardButtons } from './render-guard.js';
import { inDemo, ownerFetch, setDemo } from './demo.js';
import { renderLinksTab, renderGuardedLinks } from './render-links.js';
import type { ClaimFilter } from '../../owner/claims.js';
import './month.css';
import { mountCallScreen, type CallScreenHandle } from '../call/mount.js';
import { toTextLinks } from '../shared/link-href.js';
import { demoSessionId } from './demo.js';
import { placeDesk } from './desk-order.js';
import type { GuardedLinkView } from '../shared/link-href.js';
import { renderEvidence, renderHotspots, renderRecent, type EvidenceView, type HotspotsView, type RecentView } from './render-network.js';

const KEY_NAME = 'ghost-owner-key';
type Tab = 'overview' | 'log' | 'month' | 'texts' | 'links' | 'email' | 'lists' | 'callbacks' | 'codes' | 'network' | 'voice' | 'settings';
const TABS: readonly { id: Tab; label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'log', label: 'Decision log' },
  { id: 'month', label: 'This month' },
  { id: 'texts', label: 'Texts' },
  { id: 'links', label: 'Links' },
  { id: 'email', label: 'Check an email' },
  { id: 'lists', label: 'Allow and block' },
  { id: 'callbacks', label: 'Callbacks' },
  { id: 'codes', label: 'Access codes' },
  { id: 'network', label: 'Scam network' },
  { id: 'voice', label: 'Your voice' },
  { id: 'settings', label: 'Safety settings' },
];

interface Api {
  ok: boolean;
  error?: string;
}

async function call(path: string, key: string, body?: unknown): Promise<{ status: number; json: Api & Partial<DashboardData> & { result?: PasteReview; card?: ReviewCard; draft?: ReportDraft; filed?: Partial<Record<ReportKind, number>>; oneTimeCode?: OneTimeShown } }> {
  const res = await ownerFetch(path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  }, key);
  return { status: res.status, json: (await res.json().catch(() => ({ ok: false }))) as never };
}

export function mountDashboard(host: HTMLElement, options: { demo?: boolean } = {}): void {
  setDemo(options.demo === true);
  let tab: Tab = 'overview';
  // The two views of the desk (Requirement 37.1). The page picks one when the data arrives.
  let view: DeskView = 'simple';
  let viewChosen = false;
  let simplePage: SimplePage = 'home';
  // The Profile page has asked "Switch now?" and waits for Switch or Stay here (Requirement 38.5).
  let confirmSwitch = false;
  let period: PeriodKey = 'today';
  let textSize: TextSize = deviceTextSize();
  // What the last switch said: Saved, or the error (Requirement 37.14).
  let switchNote: SwitchNote | undefined;
  let data: DashboardData | undefined;
  let hotspots: HotspotsView | undefined;
  let recent: readonly RecentView[] = [];
  let networkError = '';
  // The normalized answer, kept for exactly one draw right after saving (Requirement 27.3).
  let shownOnce: string | undefined;
  // The decision log filter (Requirement 33).
  let logFilter: ClaimFilter = 'all';
  // A one-time code, kept for exactly one draw of the page (Requirement 35.10). Never read back from the server.
  let oneTimeShown: OneTimeShown | undefined;
  // The email result screen, so a new paste replaces the last one (Requirement 31.3).
  let emailScreen: CallScreenHandle | undefined;

  const key = (): string => sessionStorage.getItem(KEY_NAME) ?? '';
  // Guarded links in the demo carry the session id, so the check page asks the same sandbox (Requirement 29.9).
  const demoSession = (): string | undefined => (inDemo() ? demoSessionId() : undefined);

  function showKeyForm(message?: string): void {
    host.innerHTML =
      '<h2>Dashboard</h2><form id="key-form"><label for="owner-key">Owner key</label>' +
      '<input id="owner-key" type="password" autocomplete="off"><p><button type="submit" class="small primary">Open dashboard</button></p></form>' +
      '<p class="error" role="alert">' + escapeHtml(message ?? '') + '</p>';
    host.querySelector('#key-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const v = (host.querySelector('#owner-key') as HTMLInputElement).value;
      sessionStorage.setItem(KEY_NAME, v);
      void refresh();
    });
  }

  async function refresh(): Promise<void> {
    const r = await call('/api/owner/state', key());
    if (inDemo()) {
      if (r.status !== 200) {
        host.innerHTML = '<p class="error" role="alert">' + escapeHtml(r.json.error ?? 'The demo could not start. Reload the page.') + '</p>';
      } else {
        data = r.json as DashboardData;
        pickView();
        draw();
      }
      return;
    }
    if (r.status === 503) return showKeyForm(r.json.error);
    if (r.status !== 200) {
      sessionStorage.removeItem(KEY_NAME);
      return showKeyForm(r.json.error ?? 'Could not open the dashboard.');
    }
    data = r.json as DashboardData;
    pickView();
    draw();
  }

  // The first time data arrives: the device choice wins, then the owner's saved choice, then simple (Requirement 37.1).
  function pickView(): void {
    if (viewChosen || data === undefined) return;
    viewChosen = true;
    view = chooseView(deviceView(), data.allSettings?.deskView);
    const saved = deviceTab();
    if (saved !== undefined && TABS.some((t) => t.id === saved)) tab = saved as Tab;
  }

  async function send(path: string, body: unknown, errorId: string): Promise<void> {
    oneTimeShown = undefined;
    const r = await call(path, key(), body);
    if (r.status === 200) {
      data = r.json as DashboardData;
      draw();
    } else {
      const el = host.querySelector('#' + errorId);
      if (el) el.textContent = r.json.error ?? 'That did not work.';
    }
  }

  // Show the report draft for one call. The owner copies it and files it on the
  // official page. "I filed this report myself" only records the owner's word.
  async function openReport(id: string): Promise<void> {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const r = await call('/api/owner/report?id=' + encodeURIComponent(id) + '&tz=' + encodeURIComponent(tz), key());
    const view = host.querySelector<HTMLElement>('#card-view');
    if (!view) return;
    if (r.status !== 200 || r.json.draft === undefined) {
      view.innerHTML = '<p class="error" role="alert">' + escapeHtml(r.json.error ?? 'Could not build the report.') + '</p>';
      return;
    }
    const draft = r.json.draft;
    mountReportPanel(view, draft, r.json.filed ?? {}, { allowMarkFiled: true, demo: inDemo() }, (kind) => {
      void call('/api/owner/report/filed', key(), { id, kind }).then((m) => {
        if (m.status === 200) {
          data = m.json as DashboardData;
          draw();
          void openReport(id);
        }
      });
    });
  }

  // The Exchange answers hotspots and recent numbers to anyone; evidence packs need the owner key.
  async function loadNetwork(): Promise<void> {
    const h = await call('/exchange/hotspots', key());
    const r = await call('/exchange/signals/recent?limit=50', key());
    if (h.status === 200) {
      hotspots = h.json as unknown as HotspotsView;
      recent = ((r.json as unknown as { signals?: RecentView[] }).signals) ?? [];
      networkError = '';
    } else {
      networkError = 'Could not load the scam network.';
    }
    draw();
  }

  async function openEvidence(number: string): Promise<void> {
    const err = host.querySelector('#evidence-error');
    const view = host.querySelector<HTMLElement>('#card-view');
    const r = await call('/exchange/evidence/' + encodeURIComponent(number.trim()), key());
    const body = r.json as unknown as { pack?: EvidenceView; simulated?: boolean; error?: string };
    if (r.status !== 200 || body.pack === undefined) {
      if (err) err.textContent = body.error ?? 'Could not build the evidence pack.';
      if (view) view.innerHTML = '';
      return;
    }
    if (err) err.textContent = '';
    if (!view) return;
    view.innerHTML = renderEvidence(body.pack, body.simulated === true);
    view.querySelector('[data-copy-evidence]')?.addEventListener('click', () => {
      const text = view.querySelector('#evidence-text')?.textContent ?? '';
      const msg = view.querySelector('#evidence-msg');
      void navigator.clipboard?.writeText(text).then(
        () => { if (msg) msg.textContent = 'Evidence pack copied.'; },
        () => { if (msg) msg.textContent = 'Could not copy. Select the text above and copy it yourself.'; },
      );
    });
  }

  function focusHeading(): void {
    const h = host.querySelector<HTMLElement>('#tab-body h2, #tab-body h1, .hello');
    if (h === null) return;
    h.setAttribute('tabindex', '-1');
    h.focus();
  }

  // Save one switch through the owner key and say Saved, or the error (Requirement 37.14).
  async function saveSwitch(settingKey: BooleanSettingKey, checked: boolean): Promise<void> {
    const r = await call('/api/owner/settings', key(), { [settingKey]: checked });
    if (r.status === 200) {
      data = r.json as DashboardData;
      switchNote = { key: settingKey, text: 'Saved' };
    } else {
      switchNote = { key: settingKey, text: r.json.error ?? 'That did not work.', error: true };
    }
    draw();
    host.querySelector<HTMLElement>('#sw-' + settingKey + ', #guard-toggle')?.focus();
  }

  // Change the view on this device and in the owner settings (Requirement 37.1).
  async function switchView(next: DeskView): Promise<void> {
    view = next;
    viewChosen = true;
    saveDeviceView(next);
    simplePage = 'home';
    confirmSwitch = false;
    const r = await call('/api/owner/settings', key(), { deskView: next });
    if (r.status === 200) data = r.json as DashboardData;
    draw();
    focusHeading();
  }

  // The page body for the full view's tabs.
  function fullBody(d: DashboardData): string {
    const checklist = d.desk === undefined ? '' : renderChecklist(d.desk.protection);
    return tab === 'overview'
      ? renderOverview(d, period, { demo: inDemo() })
      : tab === 'log' ? renderLog(d.log, logFilter, d.desk?.tzOffsetMinutes) + (inDemo() ? renderIncoming(2) : '') : tab === 'texts' ? renderTexts(d, demoSession()) : tab === 'links' ? renderLinksTabFull(d, period) : tab === 'email' ? renderEmailTab() : tab === 'month' ? renderMonthTab(d, period, { demo: inDemo() }) : tab === 'lists' ? renderLists(d) : tab === 'callbacks' ? renderCallbacks(d) : tab === 'network' ? renderNetwork() : tab === 'voice' ? '<div id="voice-host"></div>' : tab === 'settings' ? renderSettings(d, { shownOnce, demo: inDemo() }, switchNote, checklist) : renderCodes(d, { oneTime: oneTimeShown });
  }

  // The page body for the simple view. Every page is an existing feature (Requirement 37.6).
  function simpleBody(d: DashboardData): string {
    switch (simplePage) {
      case 'calls':
        return renderLog(d.log, logFilter, d.desk?.tzOffsetMinutes) + (inDemo() ? renderIncoming(2) : '');
      case 'family':
        return renderFamily(d);
      case 'blocked':
        return renderBlocked(d);
      case 'profile':
        return renderProfile(d, { size: textSize, demo: inDemo(), confirmSwitch });
      case 'otc':
        return '<h2>One-time codes</h2>' + renderOneTime(oneTimeShown) + '<h3>Your codes</h3>' + renderCodeList(d);
      case 'check':
        return renderLinksTab(d.approvedSites ?? []) + renderEmailTab();
      case 'help':
        return renderHelp(d.trusted, d.safety);
      default:
        return renderSimpleHome(d, { size: textSize, demo: inDemo() });
    }
  }

  // Open one tab of the full view, from the menu or from a See all link. A link also moves focus to the new heading.
  function openTab(next: Tab, focus: boolean): void {
    oneTimeShown = undefined;
    tab = next;
    saveDeviceTab(tab);
    if (tab === 'network' && hotspots === undefined) void loadNetwork();
    // The Overview reads fresh numbers each time it is opened.
    if (tab === 'overview') void refresh().then(() => { if (focus) focusHeading(); });
    else {
      draw();
      if (focus) focusHeading();
    }
  }

  function draw(): void {
    if (data === undefined) return;
    const d = data;
    emailScreen?.destroy();
    emailScreen = undefined;
    const simple = view === 'simple';
    host.classList.toggle('is-simple', simple);
    document.getElementById('owner-app')?.classList.toggle('wide', !simple);
    // Only the simple home has the compact top bar, so only it hides the page header and puts the desk first.
    document.getElementById('owner-app')?.classList.toggle('is-simple-home', simple && simplePage === 'home');
    placeDesk(document.getElementById('owner-app'), host, simple && simplePage === 'home');
    // The simple view sets the page text size (20 px or 24 px). The full view keeps the usual 16 px.
    if (simple) document.documentElement.dataset['deskSize'] = textSize;
    else delete document.documentElement.dataset['deskSize'];
    if (simple) {
      host.innerHTML = renderSimpleFrame(simplePage, simpleBody(d), { size: textSize, demo: inDemo(), confirmSwitch });
    } else {
      const menu =
        '<ul class="tabs">' +
        TABS.map((t) => '<li><button type="button" data-tab="' + t.id + '"' + (t.id === tab ? ' aria-current="true"' : '') + '>' + t.label + '</button></li>').join('') +
        '</ul>';
      host.innerHTML = renderFullFrame(menu, fullBody(d));
    }
    shownOnce = undefined;
    // On a phone the made-up call block starts closed, so the calls come first (Requirement 45.6). It is one tap away.
    if (window.matchMedia('(max-width: 640px)').matches) host.querySelectorAll<HTMLDetailsElement>('details.incoming').forEach((d) => { d.open = false; });
    host.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((b) =>
      b.addEventListener('click', () => openTab(b.dataset['tab'] as Tab, false)),
    );
    // "See all" and "See what to raise" on the Overview open the tab that holds the full list (Requirement 38.18).
    host.querySelectorAll<HTMLAnchorElement>('a[data-goto-tab]').forEach((a) =>
      a.addEventListener('click', (e) => {
        e.preventDefault();
        const next = a.dataset['gotoTab'] as Tab;
        if (TABS.some((t) => t.id === next)) openTab(next, true);
      }),
    );
    const voiceHost = host.querySelector<HTMLElement>('#voice-host');
    if (voiceHost) mountVoice(voiceHost, key);
    host.querySelectorAll<HTMLButtonElement>('[data-open-card]').forEach((b) =>
      b.addEventListener('click', () => {
        void call('/api/owner/card?id=' + encodeURIComponent(b.dataset['openCard'] ?? ''), key()).then((r) => {
          const view = host.querySelector('#card-view');
          if (view && r.json.card) {
            view.innerHTML = renderReviewCard(r.json.card, { revokeButton: true });
            // One tap revokes the code (Requirement 27.7). The card stays open and says what happened.
            view.querySelectorAll<HTMLButtonElement>('[data-revoke-code]').forEach((rb) =>
              rb.addEventListener('click', () => {
                rb.disabled = true;
                void call('/api/owner/codes/revoke', key(), { id: rb.dataset['revokeCode'] }).then((rr) => {
                  if (rr.status === 200) data = rr.json as DashboardData;
                  rb.insertAdjacentHTML('afterend', '<p role="status" class="note">' + (rr.status === 200 ? 'The code is revoked. Make a new one on the Access codes tab.' : escapeHtml(rr.json.error ?? 'That did not work.')) + '</p>');
                  if (rr.status !== 200) rb.disabled = false;
                });
              }),
            );
            wireGuardButtons(view, async (id, hitId, kind) => {
              const g = await call('/api/owner/guard/respond', key(), { id, hitId, kind });
              return String((g.json as { message?: string }).message ?? g.json.error ?? 'Saved.');
            });
          }
        });
      }),
    );
    host.querySelectorAll<HTMLButtonElement>('[data-open-report]').forEach((b) =>
      b.addEventListener('click', () => void openReport(b.dataset['openReport'] ?? '')),
    );
    host.querySelectorAll<HTMLButtonElement>('[data-evidence]').forEach((b) =>
      b.addEventListener('click', () => void openEvidence(b.dataset['evidence'] ?? '')),
    );
    host.querySelector('#evidence-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      void openEvidence((host.querySelector('#evidence-number') as HTMLInputElement).value);
    });
    host.querySelector('#paste-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const text = (host.querySelector('#paste-text') as HTMLTextAreaElement).value;
      void call('/api/owner/text/review', key(), { text }).then((r) => {
        const out = host.querySelector('#paste-result');
        const err = host.querySelector('#paste-error');
        if (r.status === 200 && r.json.result !== undefined) {
          if (err) err.textContent = '';
          if (out) out.innerHTML = renderPasteResult(r.json.result, demoSession());
        } else if (err) {
          err.textContent = r.json.error ?? 'That did not work.';
        }
      });
    });
    host.querySelectorAll<HTMLButtonElement>('[data-claim]').forEach((b) =>
      b.addEventListener('click', () => {
        logFilter = (b.dataset['claim'] ?? 'all') as ClaimFilter;
        draw();
        host.querySelector<HTMLElement>('[data-claim="' + logFilter + '"]')?.focus();
      }),
    );
    host.querySelector('[data-print]')?.addEventListener('click', () => window.print());
    host.querySelector('#email-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const field = (id: string): string => (host.querySelector('#' + id) as HTMLInputElement | HTMLTextAreaElement).value;
      void call('/api/owner/email/review', key(), { from: field('email-from'), subject: field('email-subject'), body: field('email-body'), headers: field('email-headers') }).then((r) => {
        const out = host.querySelector<HTMLElement>('#email-result');
        const err = host.querySelector('#email-error');
        const result = (r.json as { result?: { review: { flags: { text: string }[] }; suspicious: boolean; guardedLinks: GuardedLinkView[] } }).result;
        if (r.status === 200 && result !== undefined && out !== null) {
          if (err) err.textContent = '';
          // The same one screen view a text uses, with the email heading and the two email buttons (Requirement 31.3).
          emailScreen?.destroy();
          emailScreen = mountCallScreen(out);
          emailScreen.showText({ suspicious: result.suspicious, flags: result.review.flags.map((f) => f.text), simulated: inDemo(), kind: 'email', links: toTextLinks(result.guardedLinks, demoSession()) });
        } else if (err) {
          err.textContent = r.json.error ?? 'That did not work.';
        }
      });
    });
    host.querySelector('#link-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const text = (host.querySelector('#link-text') as HTMLInputElement).value;
      void call('/api/owner/link/guard', key(), { text }).then((r) => {
        const out = host.querySelector('#link-result');
        const err = host.querySelector('#link-error');
        const links = (r.json as { links?: GuardedLinkView[] }).links;
        if (r.status === 200 && links !== undefined) {
          if (err) err.textContent = '';
          if (out) out.innerHTML = '<p class="note">Open the check page. The ghost checks the link first.</p>' + renderGuardedLinks(links, demoSession());
        } else if (err) {
          err.textContent = r.json.error ?? 'That did not work.';
        }
      });
    });
    host.querySelectorAll<HTMLButtonElement>('[data-site-remove]').forEach((b) =>
      b.addEventListener('click', () => void send('/api/owner/link/remove', { domain: b.dataset['siteRemove'] }, 'site-error')),
    );
    host.querySelector('#list-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const number = (host.querySelector('#list-number') as HTMLInputElement).value;
      const list = (host.querySelector('#list-which') as HTMLSelectElement).value;
      void send('/api/owner/lists', { list, op: 'add', number }, 'list-error');
    });
    host.querySelectorAll<HTMLButtonElement>('[data-remove]').forEach((b) =>
      b.addEventListener('click', () => void send('/api/owner/lists', { list: b.dataset['list'], op: 'remove', number: b.dataset['remove'] }, 'list-error')),
    );
    host.querySelectorAll<HTMLButtonElement>('[data-callback-done]').forEach((b) =>
      b.addEventListener('click', () => void send('/api/owner/callbacks/remove', { id: b.dataset['callbackDone'] }, 'list-error')),
    );
    host.querySelector<HTMLInputElement>('#guard-toggle')?.addEventListener('change', (e) => void saveSwitch('liveGuard', (e.target as HTMLInputElement).checked));
    host.querySelectorAll<HTMLInputElement>('input[data-setting]').forEach((el) =>
      el.addEventListener('change', () => void saveSwitch(el.dataset['setting'] as BooleanSettingKey, el.checked)),
    );
    host.querySelectorAll<HTMLButtonElement>('[data-period]').forEach((b) =>
      b.addEventListener('click', () => {
        period = b.dataset['period'] as PeriodKey;
        draw();
        host.querySelector<HTMLElement>('[data-period="' + period + '"]')?.focus();
      }),
    );
    // The simple view: tiles and the bottom bar open a page; Back to home returns and reads fresh numbers.
    host.querySelectorAll<HTMLButtonElement>('[data-go]').forEach((b) =>
      b.addEventListener('click', () => {
        oneTimeShown = undefined;
        confirmSwitch = false;
        simplePage = (b.dataset['go'] ?? 'home') as SimplePage;
        if (simplePage === 'home') void refresh().then(focusHeading);
        else {
          draw();
          focusHeading();
        }
      }),
    );
    host.querySelectorAll<HTMLButtonElement>('button[data-size]').forEach((b) =>
      b.addEventListener('click', () => {
        textSize = b.dataset['size'] === 'xl' ? 'xl' : 'large';
        saveTextSize(textSize);
        draw();
        host.querySelector<HTMLElement>('[data-size="' + textSize + '"]')?.focus();
      }),
    );
    host.querySelectorAll<HTMLElement>('[data-switch-view]').forEach((a) =>
      a.addEventListener('click', (e) => {
        e.preventDefault();
        void switchView(a.dataset['switchView'] === 'full' ? 'full' : 'simple');
      }),
    );
    // Profile: ask once before the detailed view opens. Stay here changes nothing (Requirement 38.5).
    host.querySelector('[data-ask-full]')?.addEventListener('click', () => {
      confirmSwitch = true;
      draw();
      host.querySelector<HTMLElement>('#confirm-box')?.focus();
    });
    host.querySelector('[data-stay]')?.addEventListener('click', () => {
      confirmSwitch = false;
      draw();
      host.querySelector<HTMLElement>('[data-ask-full]')?.focus();
    });
    host.querySelector('[data-confirm-switch]')?.addEventListener('click', () => void switchView('full'));
    host.querySelector('#trusted-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const name = (host.querySelector('#trusted-name') as HTMLInputElement).value;
      const email = (host.querySelector('#trusted-email') as HTMLInputElement).value;
      void send('/api/owner/trusted', { name, email }, 'trusted-error');
    });
    host.querySelector('[data-trusted-remove]')?.addEventListener('click', () => void send('/api/owner/trusted/remove', {}, 'trusted-error'));
    host.querySelector('[data-trusted-demo-confirm]')?.addEventListener('click', () => void send('/api/owner/trusted/confirm', {}, 'trusted-error'));
    host.querySelector('#phrase-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const question = (host.querySelector('#phrase-question') as HTMLInputElement).value;
      const answerField = host.querySelector('#phrase-answer') as HTMLInputElement;
      const answer = answerField.value;
      answerField.value = '';
      void call('/api/owner/family-phrase', key(), { question, answer }).then((r) => {
        if (r.status === 200) {
          data = r.json as DashboardData;
          shownOnce = (r.json as { answerShownOnce?: string }).answerShownOnce;
          draw();
        } else {
          const el = host.querySelector('#phrase-error');
          if (el) el.textContent = r.json.error ?? 'That did not work.';
        }
      });
    });
    host.querySelector('[data-phrase-remove]')?.addEventListener('click', () => void send('/api/owner/family-phrase/remove', {}, 'phrase-error'));
    host.querySelector('#code-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const name = (host.querySelector('#code-name') as HTMLInputElement).value;
      const value = (host.querySelector('#code-value') as HTMLInputElement).value;
      const exp = (host.querySelector('#code-expiry') as HTMLInputElement).value;
      const expiresAt = exp === '' ? undefined : new Date(exp).getTime();
      void send('/api/owner/codes', { name, value, expiresAt }, 'code-error');
    });
    host.querySelector('#otc-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const name = (host.querySelector('#otc-name') as HTMLInputElement).value;
      const expiresIn = (host.querySelector('#otc-expiry') as HTMLSelectElement).value;
      void call('/api/owner/codes/temporary', key(), { name, expiresIn }).then((r) => {
        if (r.status === 200 && r.json.oneTimeCode !== undefined) {
          oneTimeShown = r.json.oneTimeCode;
          data = r.json as DashboardData;
          draw();
        } else {
          const el = host.querySelector('#otc-error');
          if (el) el.textContent = r.json.error ?? 'That did not work.';
        }
      });
    });
    host.querySelector('[data-otc-hide]')?.addEventListener('click', () => {
      oneTimeShown = undefined;
      draw();
    });
    host.querySelector('[data-otc-copy]')?.addEventListener('click', () => {
      const line = oneTimeShown?.shareLine ?? '';
      void navigator.clipboard?.writeText(line).catch(() => undefined);
    });
    host.querySelectorAll<HTMLButtonElement>('[data-revoke]').forEach((b) =>
      b.addEventListener('click', () => void send('/api/owner/codes/revoke', { id: b.dataset['revoke'] }, 'code-error')),
    );
  }

  function renderNetwork(): string {
    if (networkError !== '') return '<p class="error" role="alert">' + escapeHtml(networkError) + '</p>';
    if (hotspots === undefined) return '<p class="note">Loading the scam network.</p>';
    return renderHotspots(hotspots) + renderRecent(recent);
  }

  if (inDemo() || key() !== '') void refresh();
  else showKeyForm();
}
