// The switches on the owner desk (Requirement 37.14). Each is a real checkbox with role switch and its own label, with a
// plain line under it. A switch the server cannot honour is shown disabled with the reason. Pure HTML; every dynamic value
// is escaped.

import { escapeHtml } from './render.js';
import type { DashboardData } from './render-dashboard.js';
import type { BooleanSettingKey } from '../../owner/settings.js';

export interface SwitchText {
  readonly key: BooleanSettingKey;
  readonly title: string;
  readonly line: string;
}

// The live call guard keeps its own section just below (it says more), so it is not repeated here.
export const SWITCHES: readonly SwitchText[] = [
  {
    key: 'codesOn',
    title: 'Access codes',
    line: 'On: a caller with a good code skips the questions. Off: nobody skips, every code is ignored and everyone is screened.',
  },
  {
    key: 'familyPhraseOn',
    title: 'Family question after a code',
    line: 'This is your family phrase. On: after a good code, a caller who asks about money is asked your family question. Off: it is not asked. Your question and answer are kept.',
  },
  {
    key: 'linkAutoOpen',
    title: 'Link guard auto-open for approved sites',
    line: 'On: a site you approved opens without the check page. Off: every link goes to the check page first.',
  },
  {
    key: 'pushAlerts',
    title: 'Push alerts',
    line: 'On: an alert goes to the browsers where you turned alerts on. Off: no push alert is sent.',
  },
  {
    key: 'emailAlerts',
    title: 'Email alerts',
    line: 'On: an email alert is sent when push cannot reach you. Off: no email alert is sent.',
  },
  {
    key: 'ownerSmsAlerts',
    title: 'Owner text alert',
    line: 'On: a short text with the caller summary goes to your own phone number. Off: no text is sent to you.',
  },
  {
    key: 'callerTextCheck',
    title: 'Caller text check',
    line: 'On: a caller who gives a name and no code can be texted a 6 digit code at the number they called from. Off: nobody is texted.',
  },
  {
    key: 'confirmedRingThrough',
    title: 'Confirmed numbers ring through',
    line: 'On: a number that passed the caller text check rings your phone with no questions, unless its caller ID failed. Off: it is still screened. Someone could fake a confirmed number, so this stays off until you choose it.',
  },
];

export interface SwitchNote {
  readonly key: string;
  readonly text: string;
  readonly error?: boolean;
}

export function renderSwitches(data: DashboardData, note?: SwitchNote, title = 'Switches'): string {
  const panel = data.settingsPanel;
  const rows = SWITCHES.map((s) => {
    const st = panel?.[s.key] ?? { on: false, available: false, reason: 'The server did not say.' };
    const id = 'sw-' + s.key;
    const status = note !== undefined && note.key === s.key ? (note.error === true ? '<span class="error">' + escapeHtml(note.text) + '</span>' : escapeHtml(note.text)) : '';
    return (
      '<li class="switch-row"><label class="switch" for="' + id + '">' +
      '<input id="' + id + '" class="switch-input" type="checkbox" role="switch" data-setting="' + s.key + '" aria-describedby="' + id + '-line ' + id + '-status"' +
      (st.on ? ' checked' : '') + (st.available ? '' : ' disabled') + '>' +
      '<span class="switch-title">' + escapeHtml(s.title) + '</span><span class="switch-state">' + (st.on ? 'On' : 'Off') + '</span></label>' +
      '<p class="note switch-line" id="' + id + '-line">' + escapeHtml(s.line) + (st.reason === undefined ? '' : ' <strong>' + escapeHtml(st.reason) + '</strong>') + (st.note === undefined ? '' : ' ' + escapeHtml(st.note)) + '</p>' +
      '<p class="switch-status" id="' + id + '-status" role="status">' + status + '</p></li>'
    );
  });
  return (
    '<section class="setting switches" aria-label="' + title + '"><h3>' + title + '</h3>' +
    '<p class="note">Each switch saves as soon as you change it.</p><ul class="switch-list">' + rows.join('') + '</ul></section>'
  );
}
