// "Your voice" tab client (task 13.1). Records from the microphone only, encodes
// 16 kHz mono 16-bit WAV in the browser, and sends it with the owner key.
import { cleanOwnerName } from '../../decoy/consent.js';
import { encodeWav } from '../../decoy/wav.js';
import { playRecording, startRecorder, type ActiveRecorder, type Recording } from './voice-recorder.js';
import { ownerFetch } from './demo.js';
import { renderVoice, type VoiceUi, type VoiceView } from './render-voice.js';

interface VoiceReply extends Partial<VoiceView> {
  ok?: boolean;
  error?: string;
}

async function api(path: string, key: string, method: 'GET' | 'POST', body?: Uint8Array): Promise<{ status: number; json: VoiceReply }> {
  const res = await ownerFetch(path, {
    method,
    headers: body === undefined ? {} : { 'content-type': 'audio/wav' },
    body: body === undefined ? undefined : (body as unknown as BodyInit),
  }, key);
  return { status: res.status, json: (await res.json().catch(() => ({ ok: false }))) as VoiceReply };
}

export function mountVoice(host: HTMLElement, getKey: () => string): void {
  let view: VoiceView | undefined;
  let ui: VoiceUi = { pending: [], listened: [], name: '', confirmDelete: false, message: '', error: '' };
  const recordings = new Map<string, Recording>();
  let active: ActiveRecorder | undefined;

  const set = (patch: Partial<VoiceUi>): void => {
    ui = { ...ui, ...patch };
    draw();
  };

  function accept(r: { status: number; json: VoiceReply }): boolean {
    if (r.status === 200 && r.json.lines !== undefined && r.json.limits !== undefined) {
      view = r.json as VoiceView;
      if (ui.name === '' && view.consent !== null) ui = { ...ui, name: view.consent.name };
      return true;
    }
    ui = { ...ui, error: r.json.error ?? 'That did not work.', message: '' };
    return false;
  }

  async function load(): Promise<void> {
    accept(await api('/api/owner/voice', getKey(), 'GET'));
    draw();
  }

  async function record(slot: string): Promise<void> {
    if (view === undefined) return;
    if (slot === 'consent' && cleanOwnerName(ui.name) === undefined) {
      set({ error: 'Type your name first (letters only).', message: '' });
      return;
    }
    const secs = slot === 'consent' ? view.limits.consentSeconds : view.limits.clipSeconds;
    try {
      active = await startRecorder(secs, (rec) => {
        active = undefined;
        recordings.set(slot, rec);
        ui = { ...ui, recording: undefined, pending: [...ui.pending.filter((s) => s !== slot), slot], listened: ui.listened.filter((s) => s !== slot), message: slot === 'consent' ? 'Recorded. Listen, then Save.' : 'Recorded. Listen, then confirm it is your voice.', error: '' };
        draw();
      });
      set({ recording: slot, error: '', message: '' });
    } catch {
      set({ error: 'Could not use the microphone. Allow it in the browser and try again.', message: '' });
    }
  }

  async function save(slot: string): Promise<void> {
    const rec = recordings.get(slot);
    if (rec === undefined || view === undefined) return;
    if (slot !== 'consent' && !ui.listened.includes(slot)) return;
    const secs = slot === 'consent' ? view.limits.consentSeconds : view.limits.clipSeconds;
    const wav = encodeWav(rec.samples, rec.rate, secs);
    const session = view.consent?.sessionId;
    if (slot !== 'consent' && session === undefined) {
      set({ error: 'Save your consent first.', message: '' });
      return;
    }
    const path =
      slot === 'consent'
        ? '/api/owner/voice/consent?name=' + encodeURIComponent(ui.name.trim())
        : '/api/owner/voice/clip/' + encodeURIComponent(slot) + '?session=' + encodeURIComponent(session ?? '') + '&confirmed=yes';
    const ok = accept(await api(path, getKey(), 'POST', wav));
    if (ok) {
      recordings.delete(slot);
      ui = { ...ui, pending: ui.pending.filter((s) => s !== slot), listened: ui.listened.filter((s) => s !== slot), error: '', message: slot === 'consent' ? 'Consent saved.' : 'Clip saved.' };
      if (slot === 'consent') {
        // A new consent starts a new session and the server removed the old clips: drop clips recorded under the old one.
        for (const s of ui.pending) recordings.delete(s);
        ui = { ...ui, pending: [], listened: [] };
      }
    }
    draw();
  }

  async function deleteAll(): Promise<void> {
    const ok = accept(await api('/api/owner/voice/delete-all', getKey(), 'POST'));
    if (ok) {
      recordings.clear();
      ui = { ...ui, pending: [], listened: [], name: '', confirmDelete: false, error: '', message: 'Your voice and consent are deleted. Mimic is off.' };
    }
    draw();
  }

  function draw(): void {
    if (view === undefined) {
      host.innerHTML = '<p class="note">Loading.</p><p class="error" role="alert">' + (ui.error === '' ? '' : ui.error.replace(/</g, '&lt;')) + '</p>';
      return;
    }
    host.innerHTML = renderVoice(view, ui);
    host.querySelector<HTMLInputElement>('#voice-name')?.addEventListener('input', (e) => {
      ui = { ...ui, name: (e.target as HTMLInputElement).value };
      const el = host.querySelector('#consent-text');
      if (el) el.textContent = 'I, ' + (ui.name.trim() === '' ? 'your name' : ui.name.trim()) + ', agree that Ghost Operator may use my recorded voice to answer calls for me.';
    });
    host.querySelectorAll<HTMLButtonElement>('[data-voice-act]').forEach((b) =>
      b.addEventListener('click', () => {
        const slot = b.dataset['slot'] ?? '';
        switch (b.dataset['voiceAct']) {
          case 'record': void record(slot); break;
          case 'stop': active?.stop(); break;
          case 'listen': { const r = recordings.get(slot); if (r !== undefined) { playRecording(r); if (slot !== 'consent' && !ui.listened.includes(slot)) set({ listened: [...ui.listened, slot] }); } break; }
          case 'confirm':
          case 'save': void save(slot); break;
          case 'discard': recordings.delete(slot); set({ pending: ui.pending.filter((s) => s !== slot), listened: ui.listened.filter((s) => s !== slot), message: '' }); break;
          case 'delete-ask': set({ confirmDelete: true }); break;
          case 'delete-no': set({ confirmDelete: false }); break;
          case 'delete-yes': void deleteAll(); break;
        }
      }),
    );
  }

  draw();
  void load();
}
