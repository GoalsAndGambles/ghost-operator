// Pure HTML for the owner dashboard tabs. Every dynamic value is escaped.

import { escapeHtml } from './render.js';
import type { LogEntry, PublicCode } from '../../owner/lists.js';
import type { CallbackEntry } from '../../owner/state.js';

export interface DashboardData {
  readonly log: readonly LogEntry[];
  readonly allow: readonly string[];
  readonly block: readonly string[];
  readonly callbacks: readonly CallbackEntry[];
  readonly codes: readonly PublicCode[];
}

function when(ms: number): string {
  return new Date(ms).toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
}

const ACTION_LABEL: Readonly<Record<string, string>> = {
  connect: 'Connect',
  voicemail: 'Voicemail',
  callback: 'Callback',
  block: 'Block',
};

export function renderLog(log: readonly LogEntry[]): string {
  if (log.length === 0) return '<h2>Decision log</h2><p class="note">No decided calls yet.</p>';
  return (
    '<h2>Decision log</h2><ul class="plain">' +
    log
      .map(
        (e) =>
          '<li><div><strong>' + escapeHtml(ACTION_LABEL[e.action] ?? e.action) + '</strong> for ' + escapeHtml(e.number) +
          '<br><span class="note">' + escapeHtml(when(e.decidedAt)) + ', ' +
          (e.decidedBy === 'owner' ? 'you decided' : e.decidedBy === 'rules' ? 'decided right away by the rules' : 'decided by the 45 second rule') +
          '. Suggested: ' + escapeHtml(e.recommended.replace('_', ' ')) + ' (risk ' + escapeHtml(e.risk) + ').' +
          (e.codeName ? ' Access code used: ' + escapeHtml(e.codeName) + '.' : '') +
          '</span><br><span class="note">' + e.reasons.map(escapeHtml).join(' ') + '</span></div>' +
          '<span class="row">' +
          (e.reportReady ? '<button type="button" class="small" data-open-report="' + escapeHtml(e.callId) + '">' + (e.filed.ftc !== undefined || e.filed.dnc !== undefined ? 'Report (marked filed)' : 'Report ready, tap to file') + '</button>' : '') +
          '<button type="button" class="small" data-open-card="' + escapeHtml(e.callId) + '">Open card</button></span></li>',
      )
      .join('') +
    '</ul>'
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

const STATUS_LABEL: Readonly<Record<string, string>> = { active: 'Active', expired: 'Expired', revoked: 'Revoked' };

export function renderCodes(data: DashboardData): string {
  return (
    '<h2>Access codes</h2><p class="note">A code lets one person or group skip screening. The code itself is never shown again after you save it.</p>' +
    '<form id="code-form"><div class="row"><div><label for="code-name">Name (who it is for)</label>' +
    '<input id="code-name" type="text" maxlength="40" autocomplete="off"></div>' +
    '<div><label for="code-value">Code (4 to 12 letters or digits)</label>' +
    '<input id="code-value" type="password" autocomplete="off" maxlength="12"></div>' +
    '<div><label for="code-expiry">Expires (optional)</label><input id="code-expiry" type="datetime-local"></div></div>' +
    '<p><button type="submit" class="small primary">Create code</button></p></form><p id="code-error" class="error" role="alert"></p>' +
    (data.codes.length === 0
      ? '<p class="note">No codes yet.</p>'
      : '<ul class="plain">' +
        data.codes
          .map(
            (c) =>
              '<li><div><strong>' + escapeHtml(c.name) + '</strong> <span class="tag">' + (STATUS_LABEL[c.status] ?? c.status) + '</span>' +
              (c.expiresAt !== undefined ? '<br><span class="note">Expires ' + escapeHtml(when(c.expiresAt)) + '</span>' : '') +
              '</div>' +
              (c.status === 'active'
                ? '<button type="button" class="small" data-revoke="' + escapeHtml(c.id) + '">Revoke</button>'
                : '') +
              '</li>',
          )
          .join('') +
        '</ul>')
  );
}
