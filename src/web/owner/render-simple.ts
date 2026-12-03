// The simple view of the owner desk (Requirement 37.3 to 37.7): a calm page for an older owner. A greeting, one plain status
// line, six big tiles, and a bottom bar. Every tile opens a feature that already exists. Pure HTML; every dynamic value is
// escaped, and every number comes from the server (data.desk), never counted here.

import { escapeHtml } from './render.js';
import { icon, type IconName } from '../shared/icons.js';
import type { DashboardData, TrustedPageView } from './render-dashboard.js';
import type { TextSize } from './view-pref.js';

export type SimplePage = 'home' | 'calls' | 'ring' | 'otc' | 'check' | 'help';

interface Tile {
  readonly id: string;
  readonly page?: SimplePage;
  readonly href?: string;
  readonly icon: IconName;
  readonly title: string;
  readonly help: string;
}

function helperHelp(t: TrustedPageView | undefined): string {
  return t?.name === undefined ? 'Find out who to call, or add a family helper.' : 'Reach ' + t.name + ', your family helper.';
}

export function simpleTiles(data: DashboardData): readonly Tile[] {
  return [
    { id: 'calls', page: 'calls', icon: 'calls', title: 'Recent calls', help: 'See who called and what the ghost did.' },
    { id: 'ring', page: 'ring', icon: 'people', title: 'People who ring through', help: 'Your codes and the numbers you always take.' },
    { id: 'otc', page: 'otc', icon: 'key', title: 'Make a one-time code', help: 'A code for one person that works once.' },
    { id: 'check', page: 'check', icon: 'link', title: 'Check a link or email', help: 'Paste it here before you tap anything.' },
    { id: 'practice', href: '/practice.html', icon: 'practice', title: 'Practice spotting scams', help: 'Try made-up messages. Nothing is at risk.' },
    { id: 'help', page: 'help', icon: 'help', title: 'Get help', help: helperHelp(data.trusted) },
  ];
}

function tileHtml(t: Tile): string {
  const inner = icon(t.icon) + '<span class="tile-title">' + escapeHtml(t.title) + '</span><span class="tile-help">' + escapeHtml(t.help) + '</span>';
  return t.href !== undefined
    ? '<li><a class="tile" href="' + escapeHtml(t.href) + '" data-tile="' + t.id + '">' + inner + '</a></li>'
    : '<li><button type="button" class="tile" data-go="' + t.page + '" data-tile="' + t.id + '">' + inner + '</button></li>';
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
export function renderHelp(t: TrustedPageView | undefined): string {
  if (t?.name === undefined) {
    return (
      '<h2>Get help</h2><p class="big-line">No family helper is saved yet.</p>' +
      '<p>A family helper is one person who is told when something looks wrong, and who can see this desk. To add one, open the full view, choose Safety settings, and fill in Trusted contact.</p>' +
      '<p><button type="button" class="primary" data-go-settings>Open the full view at Safety settings</button></p>'
    );
  }
  const mail = t.email === undefined || t.email === '' ? '' : '<p><a class="big-link" href="mailto:' + escapeHtml(t.email) + '">Email ' + escapeHtml(t.name) + '</a></p>';
  const status =
    t.status === 'confirmed'
      ? '<p>' + escapeHtml(t.name) + ' has confirmed. They get a short alert when the ghost warns you about a call.</p>'
      : '<p>' + escapeHtml(t.name) + ' has not confirmed yet. Nothing is sent to them until they do.</p>';
  return '<h2>Get help</h2><p class="big-line">Your family helper is ' + escapeHtml(t.name) + '.</p>' + mail + status;
}

function bottomBar(page: SimplePage): string {
  const item = (go: SimplePage, ic: IconName, word: string, active: boolean): string =>
    '<li><button type="button" class="bar-item" data-go="' + go + '"' + (active ? ' aria-current="page"' : '') + '>' + icon(ic) + '<span>' + word + '</span></button></li>';
  return (
    '<nav class="bottom-bar" aria-label="Main menu"><ul>' +
    item('home', 'home', 'Home', page === 'home') +
    item('calls', 'calls', 'Calls', page === 'calls') +
    item('ring', 'codes', 'Codes', page === 'ring' || page === 'otc') +
    item('help', 'help', 'Help', page === 'help') +
    '</ul></nav>'
  );
}

export interface SimpleOptions {
  readonly size: TextSize;
  readonly demo: boolean;
}

export function renderSimpleHome(data: DashboardData, opts: SimpleOptions): string {
  const status = data.desk?.status ?? 'No calls today.';
  return (
    '<div class="simple-top"><h2 class="hello">' + escapeHtml(greeting(data.ownerName)) + '</h2>' +
    (opts.demo ? '<p class="demo-tag">Demo data</p>' : '') +
    '<p class="status-line" id="status-line">' + escapeHtml(status) + '</p></div>' +
    '<ul class="tiles">' + simpleTiles(data).map(tileHtml).join('') + '</ul>' +
    sizeControl(opts.size)
  );
}

// The frame around a page: the content, a way back, the bottom bar, and the plain link to the full view.
export function renderSimpleFrame(page: SimplePage, inner: string, opts: SimpleOptions): string {
  return (
    '<div class="desk desk-simple" data-view="simple" data-size="' + opts.size + '">' +
    (page === 'home' ? '' : '<p class="back-row"><button type="button" class="back" data-go="home">Back to home</button></p>') +
    '<div class="simple-body" id="tab-body">' + inner + '</div><div id="card-view" aria-live="polite"></div>' +
    '<p class="switch-view"><a href="#full" data-switch-view="full">Show the full view</a></p>' +
    bottomBar(page) + '</div>'
  );
}
