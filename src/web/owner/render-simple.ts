// The simple view of the owner desk (Requirements 37.3 to 37.7 and 38.1 to 38.5): a calm page for an older owner. A greeting,
// a banner with the ghost and one plain status line, seven big tiles, and a bottom bar. Every tile opens a feature that
// already exists. There is no link to the full view on these pages; the switch is on the Profile page. Pure HTML; every
// dynamic value is escaped, and every number comes from the server (data.desk), never counted here.

import { escapeHtml } from './render.js';
import { badge, ghost, icon, type IconName } from '../shared/icons.js';
import type { DashboardData, TrustedPageView } from './render-dashboard.js';
import type { TextSize } from './view-pref.js';
import { whenOwner } from './when.js';
import { TEXT_COMMANDS_HELP, TEXT_COMMANDS_TITLE } from '../../owner/command-help.js';
import { renderSafetyLimits, type SafetyRowView } from './render-safety.js';

export type SimplePage = 'home' | 'calls' | 'family' | 'blocked' | 'otc' | 'check' | 'help' | 'profile';

interface Tile {
  readonly id: string;
  readonly page?: SimplePage;
  readonly href?: string;
  readonly icon: IconName;
  readonly title: string;
  readonly help: string;
  // Spans the full width of the grid (Get help, the last tile).
  readonly wide?: boolean;
}

function helperHelp(t: TrustedPageView | undefined): string {
  return t?.name === undefined ? 'Find who to call.' : 'Reach ' + t.name + '.';
}

export function simpleTiles(data: DashboardData): readonly Tile[] {
  return [
    { id: 'calls', page: 'calls', icon: 'calls', title: 'Recent calls', help: 'Who called and what the ghost did.' },
    { id: 'family', page: 'family', icon: 'family', title: 'Verified family', help: 'People who always ring through.' },
    { id: 'blocked', page: 'blocked', icon: 'blocked', title: 'Blocked calls', help: 'Numbers that are stopped.' },
    { id: 'otc', page: 'otc', icon: 'key', title: 'Make a one-time code', help: 'For a visitor or the plumber.' },
    { id: 'check', page: 'check', icon: 'check', title: 'Check a link', help: 'Paste a link or an email.' },
    { id: 'practice', href: '/practice.html', icon: 'practice', title: 'Practice spotting a scam', help: 'Made-up messages, no risk.' },
    { id: 'help', page: 'help', icon: 'help', title: 'Get help', help: helperHelp(data.trusted), wide: true },
  ];
}

function tileHtml(t: Tile): string {
  // The help line is the tile's description, not part of its name (aria-hidden keeps it out of the name). On a phone it is
  // visually hidden; on a wider screen it shows again (desk.css).
  const helpId = 'tile-help-' + t.id;
  const inner = badge(t.icon) + '<span class="tile-text"><span class="tile-title">' + escapeHtml(t.title) + '</span><span class="tile-help" id="' + helpId + '" aria-hidden="true">' + escapeHtml(t.help) + '</span></span>';
  const li = '<li class="tile-item' + (t.wide === true ? ' tile-wide' : '') + '">';
  return t.href !== undefined
    ? li + '<a class="tile" href="' + escapeHtml(t.href) + '" data-tile="' + t.id + '" aria-describedby="' + helpId + '">' + inner + '</a></li>'
    : li + '<button type="button" class="tile" data-go="' + t.page + '" data-tile="' + t.id + '" aria-describedby="' + helpId + '">' + inner + '</button></li>';
}

export function greeting(name: string | undefined): string {
  const n = name === undefined ? '' : name.trim();
  return n === '' ? 'Hello' : 'Hello, ' + n;
}

function sizeControl(size: TextSize): string {
  return (
    '<div class="size-control" role="group" aria-label="Text size"><span class="size-label">Text size</span>' +
    '<button type="button" data-size="large" aria-pressed="' + (size === 'large') + '">Large</button>' +
    '<button type="button" data-size="xl" aria-pressed="' + (size === 'xl') + '">Extra large</button></div>'
  );
}

// What the Get help page says, from whatever the owner saved. Nothing is invented: with no trusted contact it says how to add one.
// The Text commands section is always there (Requirement 41.13), in the words of src/owner/command-help.ts.
function textCommandsSection(): string {
  return '<section class="text-commands" aria-labelledby="text-commands-h"><h3 id="text-commands-h">' + escapeHtml(TEXT_COMMANDS_TITLE) + '</h3>' + TEXT_COMMANDS_HELP.map((l) => '<p>' + escapeHtml(l) + '</p>').join('') + '</section>';
}

export function renderHelp(t: TrustedPageView | undefined, safety?: readonly SafetyRowView[]): string {
  return renderHelpTop(t) + renderSafetyLimits(safety) + textCommandsSection();
}

function renderHelpTop(t: TrustedPageView | undefined): string {
  if (t?.name === undefined) {
    return (
      '<h2>Get help</h2><p class="big-line">No family helper is saved yet.</p>' +
      '<p>A family helper is one person who is told when something looks wrong, and who can see this desk. To add one, open the full view, choose Safety settings, and fill in Trusted contact. You can open the full view from Profile.</p>' +
      '<p><button type="button" class="primary" data-go="profile">Go to Profile</button></p>'
    );
  }
  const mail = t.email === undefined || t.email === '' ? '' : '<p><a class="big-link" href="mailto:' + escapeHtml(t.email) + '">Email ' + escapeHtml(t.name) + '</a></p>';
  const status =
    t.status === 'confirmed'
      ? '<p>' + escapeHtml(t.name) + ' has confirmed. They get a short alert when the ghost warns you about a call.</p>'
      : '<p>' + escapeHtml(t.name) + ' has not confirmed yet. Nothing is sent to them until they do.</p>';
  return '<h2>Get help</h2><p class="big-line">Your family helper is ' + escapeHtml(t.name) + '.</p>' + mail + status;
}

// The demo desk only: plays a made-up call or text on the call screen. Drawn on the Recent calls page, the Profile page and
// the full view Decision log (Requirement 38.9).
export function renderIncoming(_level: 2 | 3 = 3): string {
  return (
    '<details class="incoming" id="incoming" open><summary class="incoming-btn">' + icon('calls') + '<span>Try a made-up call</span></summary>' +
    '<p class="note">This plays a made-up call on the call screen: the page you open from an alert. It is not your phone\'s own call screen, and nothing is placed or saved.</p>' +
    '<p class="row"><button id="see-call" type="button" class="small primary">See an incoming call</button> <button id="see-text" type="button" class="small">See an incoming text</button></p></details>'
  );
}

function bottomBar(page: SimplePage): string {
  const item = (go: SimplePage, ic: IconName, word: string, active: boolean): string =>
    '<li><button type="button" class="bar-item" data-go="' + go + '"' + (active ? ' aria-current="page"' : '') + '>' + icon(ic) + '<span>' + word + '</span></button></li>';
  return (
    '<nav class="bottom-bar" aria-label="Main menu"><ul>' +
    item('home', 'home', 'Home', page === 'home') +
    item('calls', 'calls', 'Calls', page === 'calls' || page === 'blocked') +
    item('family', 'family', 'Family', page === 'family' || page === 'otc') +
    item('profile', 'profile', 'Profile', page === 'profile') +
    '</ul></nav>'
  );
}

export interface SimpleOptions {
  readonly size: TextSize;
  readonly demo: boolean;
  // The Profile page has asked "Switch now?" and is waiting for Switch or Stay here.
  readonly confirmSwitch?: boolean;
}

// Not set up yet: no family number and no live code. The banner then says what to do instead of "You are protected".
function setupGap(data: DashboardData): boolean {
  return data.allow.length === 0 && !data.codes.some((c) => c.status === 'active');
}

const SETUP_HELP = 'Add a family number or a code so the ghost knows who to ring through.';

function statusHtml(data: DashboardData): string {
  const status = data.desk?.status ?? 'No calls today.';
  const rest = status.replace(/^You are protected\.\s*/, '');
  // Two lines, and two sentences for a screen reader: the first is the big line, the second is the counts or what to do.
  if (setupGap(data)) {
    return '<span class="status-big">Not fully set up</span> <span class="status-rest">' + escapeHtml(SETUP_HELP) + ' ' + escapeHtml(rest) + '</span>';
  }
  return status.startsWith('You are protected.')
    ? '<span class="status-big">You are protected.</span> <span class="status-rest">' + escapeHtml(rest) + '</span>'
    : '<span class="status-rest">' + escapeHtml(status) + '</span>';
}

// The home starts with one compact top bar (a small ghost, the page heading and the greeting), then one banner, then the
// tiles (Requirements 38.12 to 38.16). The tile list keeps its name for screen readers without a visible heading.
export function renderSimpleHome(data: DashboardData, _opts: SimpleOptions): string {
  return (
    '<div class="topbar">' + ghost('topbar-ghost') +
    '<div class="topbar-text"><h1 class="topbar-name">Ghost Operator</h1><h2 class="hello">' + escapeHtml(greeting(data.ownerName)) + '</h2></div></div>' +
    '<div class="banner"><p class="status-line" id="status-line">' + statusHtml(data) + '</p>' + ghost('mascot') + '</div>' +
    '<ul class="tiles" aria-label="Quick access">' + simpleTiles(data).map(tileHtml).join('') + '</ul>'
  );
}

// The numbers in a list, each with one button. The button uses the existing list route (data-list and data-remove).
function numberList(list: 'allow' | 'block', numbers: readonly string[], button: string, empty: string): string {
  return numbers.length === 0
    ? '<p class="note">' + escapeHtml(empty) + '</p>'
    : '<ul class="plain">' +
        numbers
          .map(
            (n) =>
              '<li><span class="num">' + escapeHtml(n) + '</span><button type="button" class="small" data-list="' + list + '" data-remove="' + escapeHtml(n) + '" aria-label="' + button + ' ' + escapeHtml(n) + '">' + button + '</button></li>',
          )
          .join('') +
        '</ul>';
}

function addForm(list: 'allow' | 'block', button: string): string {
  return (
    '<form id="list-form" class="row"><div><label for="list-number">Phone number</label>' +
    '<input id="list-number" type="text" inputmode="tel" autocomplete="off" placeholder="+14045550100"></div>' +
    '<input type="hidden" id="list-which" value="' + list + '">' +
    '<button type="submit" class="small primary">' + button + '</button></form><p id="list-error" class="error" role="alert"></p>'
  );
}

// Verified family: the numbers that always ring through (the allow list) and the standing access codes (not one-time codes).
export function renderFamily(data: DashboardData): string {
  const standing = data.codes.filter((c) => c.temporary !== true);
  const codes =
    standing.length === 0
      ? '<p class="note">No codes yet.</p>'
      : '<ul class="plain">' +
        standing
          .map(
            (c) =>
              '<li><div><strong>' + escapeHtml(c.name) + '</strong> <span class="tag">' + (c.status === 'active' ? 'Active' : c.status === 'revoked' ? 'Revoked' : c.status === 'expired' ? 'Expired' : 'Used') + '</span></div>' +
              (c.status === 'active' ? '<button type="button" class="small" data-revoke="' + escapeHtml(c.id) + '" aria-label="Remove the code for ' + escapeHtml(c.name) + '">Remove</button>' : '') +
              '</li>',
          )
          .join('') +
        '</ul>';
  return (
    '<h2>Verified family</h2><p class="note">These people always ring through. Everyone else is screened first.</p>' +
    '<h3>Numbers that ring through</h3>' + numberList('allow', data.allow, 'Remove', 'No numbers yet.') + addForm('allow', 'Add a number') +
    '<h3>Codes that ring through</h3><p class="note">A code is for one person or group. The code itself is never shown again after you save it.</p>' + codes +
    (data.codeNote === undefined ? '' : '<p class="note code-note" role="note">' + escapeHtml(data.codeNote) + '</p>') +
    '<form id="code-form"><div class="row"><div><label for="code-name">Name (who it is for)</label>' +
    '<input id="code-name" type="text" maxlength="40" autocomplete="off"></div>' +
    '<div><label for="code-value">New code (exactly 6 digits)</label>' +
    '<input id="code-value" type="password" inputmode="numeric" pattern="[0-9]{6}" autocomplete="off" maxlength="6"></div>' +
    '<div><label for="code-expiry">Expires (optional)</label><input id="code-expiry" type="datetime-local"></div></div>' +
    '<p><button type="submit" class="small primary">Add a code</button></p></form><p id="code-error" class="error" role="alert"></p>'
  );
}

// Blocked calls: the block list with Unblock, and the calls the ghost or the owner stopped (read only). A number is only
// described by what the log shows; nothing here says who owns it.
export function renderBlocked(data: DashboardData): string {
  const off = data.desk?.tzOffsetMinutes;
  const seen = new Set<string>();
  const stopped = data.log.filter((e) => e.action === 'block' && !seen.has(e.number) && seen.add(e.number) !== undefined);
  const stoppedHtml =
    stopped.length === 0
      ? '<p class="note">No calls were stopped yet.</p>'
      : '<ul class="plain">' +
        stopped
          .map(
            (e) =>
              '<li><div><strong>' + escapeHtml(e.number) + '</strong> <span class="tag">' + (data.block.includes(e.number) ? 'On your block list' : 'Stopped') + '</span><br>' +
              '<span class="note">' + escapeHtml(whenOwner(e.decidedAt, off)) + ', ' + (e.decidedBy === 'owner' ? 'you blocked it' : 'blocked by the rules') + (e.byText === undefined ? '' : ' (' + escapeHtml(e.byText.toLowerCase()) + ')') + '. ' + escapeHtml(e.headline) + '</span></div></li>',
          )
          .join('') +
        '</ul>';
  return (
    '<h2>Blocked calls</h2><p class="note">A blocked caller hears a polite goodbye, and the call is logged. Unblock a number to screen it again like anyone else.</p>' +
    '<h3>Your block list</h3>' + numberList('block', data.block, 'Unblock', 'No numbers are blocked.') +
    '<h3>Block a number</h3>' + addForm('block', 'Block this number') +
    '<h3>Calls that were stopped</h3>' + stoppedHtml
  );
}

export const CONFIRM_QUESTION = 'This shows the detailed view for your family helper. Switch now?';

// Profile: the name, the text size, and at the bottom the way to the full view. The switch asks once.
export function renderProfile(data: DashboardData, opts: SimpleOptions): string {
  const name = data.ownerName === undefined || data.ownerName.trim() === '' ? undefined : data.ownerName.trim();
  const ask = opts.confirmSwitch === true
    ? '<div class="confirm" id="confirm-box" role="group" aria-labelledby="confirm-q" tabindex="-1"><p class="big-line" id="confirm-q">' + CONFIRM_QUESTION + '</p>' +
      '<p class="row"><button type="button" class="primary" data-confirm-switch>Switch</button> <button type="button" data-stay>Stay here</button></p></div>'
    : '<p><button type="button" class="primary" data-ask-full>Switch to the full view</button></p>';
  return (
    '<h2>Profile</h2>' +
    '<section class="profile-card" aria-labelledby="name-h"><h3 id="name-h">Your name</h3><p class="big-line">' + (name === undefined ? 'No name is saved.' : escapeHtml(name)) + '</p></section>' +
    '<section class="profile-card" aria-label="Text size"><h3>Text size</h3>' + sizeControl(opts.size) + '</section>' +
    (opts.demo ? renderIncoming() : '') +
    '<section class="profile-card helper-section" aria-labelledby="helper-h"><h3 id="helper-h">For your family helper</h3>' +
    '<p>The full view shows more numbers and settings. It is made for your family helper.</p>' + ask + '</section>'
  );
}

// The frame around a page: the content, a way back, and the bottom bar.
export function renderSimpleFrame(page: SimplePage, inner: string, opts: SimpleOptions): string {
  return (
    '<div class="desk desk-simple" data-view="simple" data-size="' + opts.size + '">' +
    (page === 'home' ? '' : '<p class="back-row"><button type="button" class="back" data-go="home">Back to home</button></p>') +
    '<div class="simple-body" id="tab-body">' + inner + '</div><div id="card-view" aria-live="polite"></div>' +
    bottomBar(page) + '</div>'
  );
}
