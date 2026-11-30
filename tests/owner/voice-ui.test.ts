import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { renderVoice, type VoiceUi, type VoiceView } from '../../src/web/owner/render-voice.js';

const lines = [
  { clip: 'clip-hello', intent: 'stall', text: 'Hello? Who is this?', recorded: true },
  { clip: 'clip-again', intent: 'mishear', text: 'Sorry, say that again?', recorded: false },
];
const base: VoiceView = { mimicMode: true, consent: null, lines, limits: { clipSeconds: 8, consentSeconds: 20 } };
const ui: VoiceUi = { pending: [], listened: [], name: 'Ada Lovelace', confirmDelete: false, message: '', error: '' };

describe('Your voice tab (Requirements 12.1 and 12.3)', () => {
  it('with no consent, shows the statement with the name and no clip recorders', () => {
    const html = renderVoice({ ...base, lines: lines.map((l) => ({ ...l, recorded: false })) }, ui);
    expect(html).toContain('I, Ada Lovelace, agree that Ghost Operator may use my recorded voice to answer calls for me.');
    expect(html).toContain('Save your consent first');
    expect(html).not.toContain('data-clip=');
    expect(html).not.toContain('delete-ask');
  });

  it('after consent, shows each line with its text and a written state, and a delete button', () => {
    const html = renderVoice({ ...base, consent: { name: 'Ada Lovelace', statement: 's', recordedAt: Date.parse('2026-11-30T15:00:00Z'), sessionId: 's1' } }, ui);
    expect(html).toContain('Hello? Who is this?');
    expect(html).toContain('Recorded.');
    expect(html).toContain('Not recorded.');
    expect(html).toContain('1 of 2 recorded');
    expect(html).toContain('data-voice-act="delete-ask"');
  });

  it('delete asks first, then offers the final button', () => {
    const consented = { ...base, consent: { name: 'Ada', statement: 's', recordedAt: 1, sessionId: 's1' } };
    expect(renderVoice(consented, { ...ui, confirmDelete: true })).toContain('data-voice-act="delete-yes"');
    expect(renderVoice(consented, ui)).not.toContain('data-voice-act="delete-yes"');
  });

  it('says in words when mimic mode is off on the server', () => {
    expect(renderVoice({ ...base, mimicMode: false }, ui)).toContain('Mimic mode is off on this server');
  });

  it('escapes a name that tries to add markup', () => {
    const html = renderVoice(base, { ...ui, name: '<img src=x onerror=alert(1)>' });
    expect(html).not.toContain('<img');
  });

  it('has no file input and no drop target anywhere in the page code', () => {
    for (const f of ['render-voice.ts', 'voice.ts', 'voice-recorder.ts']) {
      const src = readFileSync('src/web/owner/' + f, 'utf8');
      expect(src, f).not.toMatch(/type="file"|type=.file|ondrop|'drop'|dragover|showOpenFilePicker|FileReader/);
    }
    expect(renderVoice({ ...base, consent: { name: 'A', statement: 's', recordedAt: 1, sessionId: 's1' } }, ui)).not.toContain('type="file"');
  });

  it('a pending clip can be saved only after listening, with the exact confirm words', () => {
    const consented = { ...base, consent: { name: 'Ada', statement: 's', recordedAt: 1, sessionId: 's1' } };
    const before = renderVoice(consented, { ...ui, pending: ['clip-again'] });
    expect(before).toContain('data-voice-act="listen"');
    expect(before).not.toContain('data-voice-act="confirm"');
    expect(before).not.toContain('>Yes, that is my voice</button>');
    const after = renderVoice(consented, { ...ui, pending: ['clip-again'], listened: ['clip-again'] });
    expect(after).toContain('data-voice-act="confirm"');
    expect(after).toContain('>Yes, that is my voice</button>');
  });

  it('says plainly that this is not speaker verification', () => {
    for (const html of [renderVoice(base, ui), renderVoice({ ...base, consent: { name: 'A', statement: 's', recordedAt: 1, sessionId: 's1' } }, ui)]) {
      expect(html).toContain('It is not speaker verification, and it does not prove who is speaking.');
    }
  });});
