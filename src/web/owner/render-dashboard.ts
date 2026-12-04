// Pure HTML for the owner dashboard tabs. Every dynamic value is escaped.

import { escapeHtml } from './render.js';
import { relativeWhen } from './when.js';
import { badge, icon, type IconName } from '../shared/icons.js';
import { plainAction } from '../shared/labels.js';
import { phoneHtml } from '../shared/phone.js';
import { renderFamilyPhrase, type FamilyPhraseOptions, type FamilyPhrasePageView } from './render-phrase.js';
import type { LogEntry, PublicCode } from '../../owner/lists.js';
import { CLAIMS, CLAIM_LABEL, claimCounts, filterLog, type ClaimFilter } from '../../owner/claims.js';
import type { CallbackEntry } from '../../owner/state.js';
import type { PasteReview, TextRecord } from '../../owner/texts.js';
import type { GuardWarning } from '../../owner/guard.js';
import type { GuardedLinkView } from '../shared/link-href.js';
import type { MonthReport } from '../../owner/month-report.js';
import { renderGuardedLinks, type ApprovedSiteView } from './render-links.js';
import { renderSwitches, type SwitchNote } from './render-switches.js';
import { renderSafetyLimits, type SafetyRowView } from './render-safety.js';
import type { DeskView, SwitchState } from '../../owner/desk-stats.js';
import type { BooleanSettingKey, OwnerSettings } from '../../owner/settings.js';

export interface DashboardData {
  readonly log: readonly LogEntry[];
  readonly allow: readonly string[];
  readonly block: readonly string[];
  readonly callbacks: readonly CallbackEntry[];
  readonly codes: readonly PublicCode[];
  // A plain note suggesting a 6 digit code, while an older standing code may be shorter (Requirement 35.7).
  readonly codeNote?: string;
  readonly texts: readonly (TextRecord & { readonly guardedLinks?: readonly GuardedLinkView[] })[];
  // Sites the owner approved in the link guard (Requirement 29).
  readonly approvedSites?: readonly ApprovedSiteView[];
  // The monthly report (Requirement 32), counted from the store.
  readonly month?: MonthReport;
  readonly sms: { readonly repliesPending: boolean; readonly notice?: string };
  readonly settings?: { readonly liveGuard: boolean; readonly available: boolean };
  readonly guardWarnings?: readonly GuardWarning[];
  readonly trusted?: TrustedPageView;
  readonly familyPhrase?: FamilyPhrasePageView;
  // The numbers both desk views show, counted on the server (Requirement 37.16).
  readonly desk?: DeskView;
  readonly settingsPanel?: Readonly<Record<BooleanSettingKey, SwitchState>>;
  readonly allSettings?: OwnerSettings;
  readonly ownerName?: string;
  // Each cap and what has been used, in plain words (Requirement 43.13). Absent in the demo desk.
  readonly safety?: readonly SafetyRowView[];
  readonly linksReviewed?: readonly { readonly domain: string; readonly verdict: 'safe' | 'unsure' | 'scam'; readonly at: number; readonly approved: boolean }[];
}

// The trusted contact as the page sees it (src/server/trusted-routes.ts trustedView).
export interface TrustedPageView {
  readonly name?: string;
  readonly email?: string;
  readonly status?: 'pending' | 'confirmed';
  readonly addedAt?: number;
  readonly confirmedAt?: number;
  readonly confirmSendError?: 'email_not_configured' | 'send_failed';
  readonly emailReady: boolean;
  readonly demo?: boolean;
}


function when(ms: number): string {
  return new Date(ms).toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
}


// Plain buttons, not tabs, with a count on each: who the caller said they were (Requirement 33). A call with an
// unanswered warning is always listed, whatever button is pressed. One row of chips that scrolls sideways and never breaks a word (Requirement 45.6).
function claimButtons(log: readonly LogEntry[], filter: ClaimFilter): string {
  const counts = claimCounts(log);
  return (
    '<div class="claim-filter" role="group" aria-label="Who they say they are"><p class="note">Who they say they are:</p><div class="chips">' +
    (['all', ...CLAIMS] as const)
      .map((c) => '<button type="button" class="small chip" data-claim="' + c + '" aria-pressed="' + (c === filter) + '">' + CLAIM_LABEL[c] + ' (' + counts[c] + ')</button>')
      .join('') +
    '</div></div>'
  );
}

// The verdict chip: a word and an icon, never color alone. The words are the plain ones of the senior views.
const VERDICT_CHIP: Readonly<Record<string, { readonly word: string; readonly cls: string; readonly icon: IconName }>> = {
  connect: { word: 'Rang through', cls: 'chip-ok', icon: 'ring' },
  block: { word: 'Blocked', cls: 'chip-bad', icon: 'blocked' },
  voicemail: { word: 'Sent to voicemail', cls: 'chip-quiet', icon: 'voicemail' },
  callback: { word: 'Callback', cls: 'chip-quiet', icon: 'calls' },
};

// The whole why line, only with its spaces tidied. CSS clamps it past two lines; the full text stays in the row for a screen reader.
function oneLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

// What the old paragraph said and the row no longer shows: who decided, what the rules suggested, the code used and the reasons.
// It stays in the row for a screen reader and the full card has the same facts for everyone else.
function fineText(e: LogEntry): string {
  const by = e.decidedBy === 'owner' ? 'you decided' : e.decidedBy === 'rules' ? 'decided right away by the rules' : e.decidedBy === 'caller' ? 'chosen by the caller' : 'decided by the 45 second rule';
  return (
    escapeHtml(by) + '. Suggested: ' + escapeHtml(plainAction(e.recommended)) + ' (risk ' + escapeHtml(e.risk) + ').' +
    (e.codeName ? ' Access code used: ' + escapeHtml(e.codeName) + '.' : '') +
    ' Says they are: ' + CLAIM_LABEL[e.claim] + '. ' + e.reasons.map(escapeHtml).join(' ')
  );
}

// One compact row: icon badge, who, verdict chip, plain time, one short line of why. The whole row opens the full card.
function callRow(e: LogEntry, offsetMinutes: number | undefined, nowMs: number): string {
  const v = VERDICT_CHIP[e.action] ?? { word: plainAction(e.action), cls: 'chip-quiet', icon: 'calls' as IconName };
  const label = CLAIM_LABEL[e.claim] as string | undefined;
  const who = label !== undefined && e.claim !== 'unknown' ? escapeHtml(label) : phoneHtml(e.number);
  const when = relativeWhen(e.decidedAt, offsetMinutes, nowMs);
  const filed = e.filed.ftc !== undefined || e.filed.dnc !== undefined;
  return (
    '<li class="call-item"><button type="button" class="call-row" data-open-card="' + escapeHtml(e.callId) + '">' +
    badge(v.icon) +
    '<span class="call-main"><span class="call-top"><span class="call-who">' + who + '</span><span class="call-when">' + escapeHtml(when) + '</span></span>' +
    '<span class="call-meta"><span class="chip-verdict ' + v.cls + '">' + icon(v.icon) + '<span>' + v.word + '</span></span>' +
    '</span>' +
    '<span class="call-why">' + escapeHtml(oneLine(e.headline)) + '</span>' +
    (e.byText === undefined ? '' : '<span class="call-bytext">' + escapeHtml(e.byText) + '.</span>') +
    '<span class="visually-hidden">' + fineText(e) + '</span></span></button>' +
    (e.warning ? '<p class="call-warning"><strong>A scam warning on this call is still waiting for you.</strong></p>' : '') +
    (e.reportReady
      ? '<p class="call-report"><button type="button" class="chip-report" data-open-report="' + escapeHtml(e.callId) + '" aria-label="' + (filed ? 'Report (marked filed)' : 'Report ready, tap to file') + '">' + icon('report') + '<span>' + (filed ? 'Marked filed' : 'Report ready') + '</span></button></p>'
      : '') +
    '</li>'
  );
}

export function renderLog(all: readonly LogEntry[], filter: ClaimFilter = 'all', offsetMinutes?: number, nowMs: number = Date.now()): string {
  if (all.length === 0) return '<h2>Decision log</h2><p class="note">No decided calls yet.</p>';
  const log = filterLog(all, filter);
  const hidden = all.length - log.length;
  return (
    '<h2>Decision log</h2>' + claimButtons(all, filter) +
    (hidden > 0 ? '<p class="note" role="status">Showing ' + log.length + ' of ' + all.length + ' calls.</p>' : '') +
    '<ul class="call-list">' + log.map((e) => callRow(e, offsetMinutes, nowMs)).join('') + '</ul>'
  );
}
function listBlock(title: string, list: 'allow' | 'block', numbers: readonly string[], help: string): string {
  return (
    '<h3>' + title + '</h3><p class="note">' + help + '</p><ul class="plain">' +
    (numbers.length === 0
      ? '<li class="note">Empty.</li>'
      : numbers
          .map(
            (n) =>
              '<li><span>' + escapeHtml(n) + '</span><button type="button" class="small" data-list="' + list +
              '" data-remove="' + escapeHtml(n) + '" aria-label="Remove ' + escapeHtml(n) + ' from the ' + list + ' list">Remove</button></li>',
          )
          .join('')) +
    '</ul>'
  );
}

export function renderLists(data: DashboardData): string {
  return (
    '<h2>Allow and block lists</h2>' +
    '<form id="list-form" class="row"><div><label for="list-number">Phone number</label>' +
    '<input id="list-number" type="text" inputmode="tel" autocomplete="off" placeholder="+14045550100"></div>' +
    '<div><label for="list-which">List</label><select id="list-which"><option value="allow">Allow (always connects)</option>' +
    '<option value="block">Block (call ends)</option></select></div>' +
    '<button type="submit" class="small primary">Add</button></form><p id="list-error" class="error" role="alert"></p>' +
    listBlock('Allow list', 'allow', data.allow, 'These numbers connect right away. A number is on one list at a time.') +
    listBlock('Block list', 'block', data.block, 'These calls end politely and are logged.')
  );
}

export function renderCallbacks(data: DashboardData): string {
  return (
    '<h2>Callback list</h2>' +
    (data.callbacks.length === 0
      ? '<p class="note">No callback requests.</p>'
      : '<ul class="plain">' +
        data.callbacks
          .map(
            (c) =>
              '<li><div><strong>' + escapeHtml(c.number) + '</strong><br><span class="note">Asked ' + escapeHtml(when(c.requestedAt)) +
              '</span></div><button type="button" class="small" data-callback-done="' + escapeHtml(c.id) + '">Mark done</button></li>',
          )
          .join('') +
        '</ul>')
  );
}

const STATUS_LABEL: Readonly<Record<string, string>> = { active: 'Active', expired: 'Expired', revoked: 'Revoked', used: 'Used' };

export interface OneTimeShown {
  readonly name: string;
  readonly value: string;
  readonly shareLine: string;
  readonly expiresAt: number;
  readonly oneUse: boolean;
}

// Requirement 35.10 to 35.13. The value is drawn only from the answer that made it, once, and never from stored data.
export function renderOneTime(shown: OneTimeShown | undefined): string {
  return (
    '<section aria-label="One-time code"><h3>Make a one-time code</h3>' +
    '<p class="note">A code for one person, made here. It works once and then stops working. You see it only now, so copy the line below and send it to them.</p>' +
    '<form id="otc-form"><div class="row"><div><label for="otc-name">Name (who it is for)</label>' +
    '<input id="otc-name" type="text" maxlength="40" autocomplete="off"></div>' +
    '<div><label for="otc-expiry">Expires after</label><select id="otc-expiry">' +
    '<option value="1h">1 hour</option><option value="24h" selected>24 hours</option><option value="7d">7 days</option></select></div></div>' +
    '<p><button type="submit" class="small primary">Make a one-time code</button></p></form><p id="otc-error" class="error" role="alert"></p>' +
    (shown === undefined
      ? ''
      : '<div class="otc-shown" role="status"><p class="note">Shown once. Copy it now.</p><p class="otc-line" id="otc-line">' + escapeHtml(shown.shareLine) + '</p>' +
        '<p class="note">For ' + escapeHtml(shown.name) + '. Expires ' + escapeHtml(when(shown.expiresAt)) + (shown.oneUse ? '. Works once.' : '.') + '</p>' +
        '<p><button type="button" class="small primary" data-otc-copy>Copy this line</button> <button type="button" class="small" data-otc-hide>I have copied it, hide it</button></p></div>') +
    '</section>'
  );
}

export function renderCodes(data: DashboardData, options: { readonly oneTime?: OneTimeShown } = {}): string {
  return (
    '<h2>Access codes</h2><p class="note">A code lets one person or group skip screening. The code itself is never shown again after you save it.</p>' +
    (data.codeNote === undefined ? '' : '<p class="note code-note" role="note">' + escapeHtml(data.codeNote) + '</p>') +
    '<form id="code-form"><div class="row"><div><label for="code-name">Name (who it is for)</label>' +
    '<input id="code-name" type="text" maxlength="40" autocomplete="off"></div>' +
    '<div><label for="code-value">New code (exactly 6 digits)</label>' +
    '<input id="code-value" type="password" inputmode="numeric" pattern="[0-9]{6}" autocomplete="off" maxlength="6"></div>' +
    '<div><label for="code-expiry">Expires (optional)</label><input id="code-expiry" type="datetime-local"></div></div>' +
    '<p><button type="submit" class="small primary">Create code</button></p></form><p id="code-error" class="error" role="alert"></p>' +
    renderOneTime(options.oneTime) +
    renderCodeList(data)
  );
}

// The codes that exist: name, state, expiry, and Revoke. Never a value (Requirement 35.13).
export function renderCodeList(data: DashboardData): string {
  return (
    data.codes.length === 0
      ? '<p class="note">No codes yet.</p>'
      : '<ul class="plain">' +
        data.codes
          .map(
            (c) =>
              '<li><div><strong>' + escapeHtml(c.name) + '</strong> <span class="tag">' + (STATUS_LABEL[c.status] ?? c.status) + '</span>' +
              (c.temporary === true ? ' <span class="tag">One-time</span> <span class="note">' + (c.used === true ? 'Used' : 'Not used yet') + '</span>' : '') +
              (c.expiresAt !== undefined ? '<br><span class="note">Expires ' + escapeHtml(when(c.expiresAt)) + '</span>' : '') +
              '</div>' +
              (c.status === 'active'
                ? '<button type="button" class="small" data-revoke="' + escapeHtml(c.id) + '">Revoke</button>'
                : '') +
              '</li>',
          )
          .join('') +
        '</ul>'
  );
}
function flagList(flags: readonly { text: string }[]): string {
  return flags.length === 0
    ? '<p class="note">No red flags matched. This does not mean the text is safe.</p>'
    : '<ul>' + flags.map((f) => '<li>' + escapeHtml(f.text) + '</li>').join('') + '</ul>';
}

function domainList(domains: readonly string[]): string {
  return domains.length === 0
    ? ''
    : '<p class="note">Link domains, read as text only (nothing was opened): ' +
      domains.map((d) => '<code>' + escapeHtml(d) + '</code>').join(', ') + '</p>';
}

function missingNote(lookup: { missing: readonly string[] } | undefined): string {
  return lookup !== undefined && lookup.missing.length > 0
    ? '<p class="note">Lookups not available: ' + escapeHtml(lookup.missing.join(', ')) + '.</p>'
    : '';
}

export function renderPasteResult(r: PasteReview & { readonly guardedLinks?: readonly GuardedLinkView[] }, demoSession?: string): string {
  return (
    '<section class="panel" aria-label="Pasted text review"><h3>' + (r.suspicious ? 'Red flags found' : 'No red flags found') + '</h3>' +
    flagList([...r.review.flags, ...r.lookupFlags]) + domainList(r.review.domains) +
    (r.numbers.length > 0 ? r.numbers.map((n) => missingNote(n.lookup)).join('') : '') +
    renderGuardedLinks(r.guardedLinks, demoSession) +
    '<ul>' + r.advice.map((a) => '<li>' + escapeHtml(a) + '</li>').join('') + '</ul></section>'
  );
}

export function renderTexts(data: DashboardData, demoSession?: string): string {
  const notice = data.sms.repliesPending
    ? '<p class="note" role="status"><strong>Text replies:</strong> ' + escapeHtml(data.sms.notice ?? 'replies pending carrier approval') +
      '. No text is sent from this number.</p>'
    : '<p class="note" role="status"><strong>Text replies:</strong> on. At most one screening question per sender per day. STOP is always honored.</p>';
  const list =
    data.texts.length === 0
      ? '<p class="note">No texts yet. People text the Ghost Operator screening number, not your carrier number. Texts to your own number are never seen here; paste one below to review it.</p>'
      : '<ul class="plain">' +
        data.texts
          .map(
            (x) =>
              '<li><div><strong>' + escapeHtml(x.from) + '</strong> <span class="tag">' +
              (x.trusted !== undefined
                ? 'Trusted (' + (x.trusted.via === 'allow_list' ? 'allow list' : 'access code' + (x.trusted.name ? ': ' + x.trusted.name : '')) + ')'
                : x.blocked
                  ? 'Block list'
                  : x.stop
                    ? 'Asked to stop'
                    : x.suspicious
                      ? 'Red flags'
                      : 'No red flags') +
              '</span><br><span class="note">' + escapeHtml(when(x.receivedAt)) + '</span>' +
              '<p>' + escapeHtml(x.body) + '</p>' +
              flagList([...x.review.flags, ...x.lookupFlags]) + domainList(x.review.domains) + renderGuardedLinks(x.guardedLinks, demoSession) + missingNote(x.sender) +
              '<p class="note">Reply: ' + escapeHtml(x.reply.why ?? (x.reply.status === 'sent' ? 'a screening question was sent' : 'none')) + '</p>' +
              '</div></li>',
          )
          .join('') +
        '</ul>';
  return (
    '<h2>Texts</h2>' + notice + list +
    '<h3>Paste a text to review</h3><p class="note">Use this for texts that came to your own number. Links are read as plain text and never opened. The pasted text is not saved.</p>' +
    '<form id="paste-form"><label for="paste-text">Text message</label><textarea id="paste-text" rows="4" maxlength="1600"></textarea>' +
    '<p><button type="submit" class="small primary">Review</button></p></form><p id="paste-error" class="error" role="alert"></p><div id="paste-result" aria-live="polite"></div>'
  );
}
// Check an email (Requirement 31): paste the sender, the subject and the message. Read as text only.
export function renderEmailTab(): string {
  return (
    '<h2>Check an email</h2>' +
    '<p class="note">Paste what you see in an email you are unsure about. Ghost Operator does not read or change your mailbox, and nothing you paste is saved. Links are read as text and never opened. Forwarding emails to a real inbox is future work and is not built.</p>' +
    '<form id="email-form"><div><label for="email-from">Sender (the From line)</label><input id="email-from" type="text" maxlength="300" autocomplete="off" placeholder="Name &lt;name@example.com&gt;"></div>' +
    '<div><label for="email-subject">Subject</label><input id="email-subject" type="text" maxlength="300" autocomplete="off"></div>' +
    '<div><label for="email-body">Message</label><textarea id="email-body" rows="6" maxlength="5000"></textarea></div>' +
    '<div><label for="email-headers">Headers (optional, only needed to see a different reply-to)</label><textarea id="email-headers" rows="3" maxlength="3000" placeholder="Reply-To: name@example.com"></textarea></div>' +
    '<p><button type="submit" class="small primary">Check this email</button></p></form><p id="email-error" class="error" role="alert"></p><div id="email-result"></div>'
  );
}

// Safety settings: the live call guard (Requirement 22.1). Off unless the owner turns it on.
export function renderSettings(data: DashboardData, phraseOpts: FamilyPhraseOptions = {}, note?: SwitchNote, checklist = ''): string {
  const s = data.settings ?? { liveGuard: false, available: false };
  return (
    '<h2>Safety settings</h2>' +
    checklist +
    renderSwitches(data, note) +
    '<section class="setting" aria-label="Live call guard"><h3>Live call guard</h3>' +
    '<p>When you accept a call, Ghost Operator can keep reading the caller\'s side of it as text and warn you at once if the caller starts using scam tactics, such as asking for gift cards, a wire, or secrecy. ' +
    'It never hangs up or blocks by itself. It stores text only, no audio, and deletes it with the call record.</p>' +
    '<label class="setting-row" for="guard-toggle"><input id="guard-toggle" type="checkbox"' + (s.liveGuard ? ' checked' : '') + '> Keep listening during calls I accept</label>' +
    '<p class="note" id="guard-state">' +
    (s.liveGuard
      ? s.available
        ? 'On. The guard starts when you accept a call.'
        : 'On in your settings, but this server has not switched the guard on (LIVE_GUARD), so nothing listens yet.'
      : 'Off. Nothing listens to your calls.') +
    '</p><p id="guard-error" class="error" role="alert"></p><p class="switch-status" id="sw-liveGuard-status" role="status">' + (note?.key === 'liveGuard' ? escapeHtml(note.text) : '') + '</p></section>' +
    renderTrusted(data.trusted ?? { emailReady: false }) +
    renderFamilyPhrase(data.familyPhrase ?? { set: false }, phraseOpts) +
    renderSafetyLimits(data.safety)
  );
}

function renderTrusted(t: TrustedPageView): string {
  const parts: string[] = ['<section class="setting" aria-label="Trusted contact"><h3>Trusted contact</h3>'];
  parts.push('<p>Choose one person to get a short email when the live call guard warns you or a high-risk caller is blocked. The email has the time, a masked number and one line of reason, never what was said and never an access code.</p>');
  if (t.demo === true) parts.push('<p class="banner-sim"><strong>Demo: no email is sent.</strong> The confirm step is a button here, because no real email arrives.</p>');
  else if (!t.emailReady) parts.push('<p class="warn">Email is not set up on this server, so nothing can be sent to a trusted contact.</p>');
  if (t.name === undefined || t.status === undefined) {
    parts.push(
      '<form id="trusted-form"><div><label for="trusted-name">Their name</label><input id="trusted-name" type="text" maxlength="60" autocomplete="off"></div>' +
        '<div><label for="trusted-email">Their email</label><input id="trusted-email" type="text" inputmode="email" maxlength="200" autocomplete="off" placeholder="name@example.com"></div>' +
        '<p><button type="submit" class="small primary">Add trusted contact</button></p></form>',
    );
  } else {
    parts.push('<p><strong>' + escapeHtml(t.name) + '</strong> (' + escapeHtml(t.email ?? '') + ')</p>');
    if (t.status === 'confirmed') {
      parts.push('<p id="trusted-state">Confirmed. They get a short alert, never what was said.</p>');
    } else {
      parts.push('<p id="trusted-state">Waiting for them to confirm. Nothing else is sent until they confirm.' + (t.confirmSendError === 'send_failed' ? ' The confirmation email could not be sent. Remove them and try again.' : '') + '</p>');
      if (t.demo === true) parts.push('<p><button type="button" class="small" data-trusted-demo-confirm>Pretend they confirmed (demo only)</button></p>');
    }
    parts.push('<p><button type="button" class="small" data-trusted-remove>Remove trusted contact</button></p>');
  }
  parts.push('<p id="trusted-error" class="error" role="alert"></p></section>');
  return parts.join('');
}