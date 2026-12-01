// HTML for the "Your voice" tab (task 13.1). Pure string builders, so they are
// unit tested without a browser. Every line of text is shown (captions), and
// every state is written in words, never by color alone.

import { consentStatement } from '../../decoy/consent.js';
import { escapeHtml } from './render.js';

export interface VoiceLineView {
  readonly clip: string;
  readonly intent: string;
  readonly text: string;
  readonly recorded: boolean;
}

export interface VoiceView {
  readonly mimicMode: boolean;
  readonly consent: { readonly name: string; readonly statement: string; readonly recordedAt: number; readonly sessionId: string } | null;
  readonly lines: readonly VoiceLineView[];
  readonly limits: { readonly clipSeconds: number; readonly consentSeconds: number };
  // The judge demo desk: the steps are shown, but nothing can be recorded or uploaded.
  readonly demo?: boolean;
}

export interface VoiceUi {
  // The slot being recorded now: "consent" or a clip id.
  readonly recording?: string;
  // Slots recorded in this tab but not saved yet.
  readonly pending: readonly string[];
  // Pending slots the owner has played back. A clip can be confirmed only after that.
  readonly listened: readonly string[];
  readonly name: string;
  readonly confirmDelete: boolean;
  readonly message: string;
  readonly error: string;
}

const INTENT_LABEL: Readonly<Record<string, string>> = {
  stall: 'Stalling',
  mishear: 'Mishearing',
  ask_back: 'Asking back',
  wander_off: 'Wandering off',
  end: 'Saying goodbye',
};

function controls(slot: string, ui: VoiceUi, limit: number, saved: boolean, demo = false): string {
  if (demo) return '<span class="note">Recording is off in the demo.</span>';
  const attr = (act: string): string => ' data-voice-act="' + act + '" data-slot="' + escapeHtml(slot) + '"';
  if (ui.recording === slot) {
    return '<span role="status">Recording, up to ' + String(limit) + ' seconds.</span> <button type="button" class="small primary"' + attr('stop') + '>Stop</button>';
  }
  if (ui.pending.includes(slot)) {
    const listen = '<button type="button" class="small"' + attr('listen') + '>Listen</button> ';
    const discard = ' <button type="button" class="small"' + attr('discard') + '>Discard</button>';
    if (slot === 'consent') {
      return '<span>Recorded, not saved yet.</span> ' + listen + '<button type="button" class="small primary"' + attr('save') + '>Save</button>' + discard;
    }
    // A clip is saved only after the owner has played it back and confirmed it.
    if (!ui.listened.includes(slot)) {
      return '<span>Recorded, not saved yet. Listen to it first.</span> ' + listen + discard;
    }
    return '<span>Is this your voice?</span> ' + listen + '<button type="button" class="small primary"' + attr('confirm') + '>Yes, that is my voice</button>' + discard;
  }
  const busy = ui.recording !== undefined ? ' disabled' : '';
  return '<button type="button" class="small"' + attr('record') + busy + '>' + (saved ? 'Record again' : 'Record') + '</button>';
}

function consentStep(view: VoiceView, ui: VoiceUi): string {
  const name = ui.name.trim();
  const statement = name === '' ? consentStatement('your name') : consentStatement(name);
  const done = view.consent === null ? '' : '<p>Consent saved for ' + escapeHtml(view.consent.name) + ' on ' + escapeHtml(new Date(view.consent.recordedAt).toLocaleString()) + '.</p>';
  return (
    '<h3>Step 1. Consent</h3>' + done +
    '<p><label for="voice-name">Your name</label> <input id="voice-name" type="text" maxlength="60" autocomplete="name" value="' + escapeHtml(ui.name) + '"></p>' +
    '<p>Read this aloud, in your own voice, when you press Record:</p>' +
    '<blockquote id="consent-text">' + escapeHtml(statement) + '</blockquote>' +
    '<p>' + controls('consent', ui, view.limits.consentSeconds, view.consent !== null, view.demo === true) + '</p>'
  );
}

function clipsStep(view: VoiceView, ui: VoiceUi): string {
  if (view.consent === null && view.demo !== true) {
    return '<h3>Step 2. Your phrases</h3><p class="note">Save your consent first. Clips can be recorded only after that.</p>';
  }
  const rows = view.lines
    .map(
      (l) =>
        '<li data-clip="' + escapeHtml(l.clip) + '"><strong>' + escapeHtml(INTENT_LABEL[l.intent] ?? l.intent) + ':</strong> &ldquo;' + escapeHtml(l.text) + '&rdquo; ' +
        '<span class="clip-state">' + (l.recorded ? 'Recorded.' : 'Not recorded.') + '</span> ' + controls(l.clip, ui, view.limits.clipSeconds, l.recorded, view.demo === true) + '</li>',
    )
    .join('');
  const count = view.lines.filter((l) => l.recorded).length;
  return (
    '<h3>Step 2. Your phrases</h3><p>Read each line aloud as written, using your own voice. Each clip is saved only after you play it back and tap Yes, that is my voice. ' + String(count) + ' of ' + String(view.lines.length) + ' recorded. ' +
    'A line with no clip is spoken in the plain voice.</p><ul class="clip-list">' + rows + '</ul>'
  );
}

function deleteStep(view: VoiceView, ui: VoiceUi): string {
  const any = view.consent !== null || view.lines.some((l) => l.recorded);
  if (!any) return '';
  const body = ui.confirmDelete
    ? '<p>This deletes your consent recording and every clip, and turns mimic off now. It cannot be undone.</p>' +
      '<button type="button" class="small primary" data-voice-act="delete-yes">Yes, delete everything</button> <button type="button" class="small" data-voice-act="delete-no">Keep them</button>'
    : '<button type="button" class="small" data-voice-act="delete-ask">Delete my voice and consent</button>';
  return '<h3>Delete</h3>' + body;
}

export function renderVoice(view: VoiceView, ui: VoiceUi): string {
  const mode = view.demo === true
    ? '<p class="banner-sim"><strong>Recording is off in the demo.</strong> Nothing is recorded, uploaded or saved. The steps and the phrase list below are what you would see on your own desk.</p>'
    : view.mimicMode
    ? '<p class="note">Mimic mode is on for this server. On a high-confidence scam call only, the decoy plays your clips for the lines you recorded.</p>'
    : '<p class="note">Mimic mode is off on this server (MIMIC_MODE is not set to on). Nothing you record is played. The decoy uses the plain voice.</p>';
  return (
    '<h2>Your voice</h2>' +
    '<p>Optional. Only your own voice, only after you record your consent, only on scam calls the decoy takes. You record each phrase live here with the microphone. You can delete everything at any time.</p>' +
    '<p class="note">This checks your consent and your own confirmation. It is not speaker verification, and it does not prove who is speaking.</p>' +
    mode + consentStep(view, ui) + clipsStep(view, ui) + deleteStep(view, ui) +
    '<p class="error" role="alert">' + escapeHtml(ui.error) + '</p><p class="note" role="status">' + escapeHtml(ui.message) + '</p>'
  );
}
