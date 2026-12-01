// Pure pieces of the judge demo desk page: path mapping, the own-voice step and the report panel.
import { describe, expect, it } from 'vitest';
import { demoPath, isDemoUrl } from '../../src/web/owner/demo.js';
import { renderVoice, type VoiceUi, type VoiceView } from '../../src/web/owner/render-voice.js';
import { renderReportPanel } from '../../src/web/owner/render-report.js';
import { buildReport } from '../../src/report/draft.js';
import { decide } from '../../src/engine/index.js';
import type { CallRecord } from '../../src/owner/calls.js';

const ui: VoiceUi = { pending: [], listened: [], name: '', confirmDelete: false, message: '', error: '' };
const view: VoiceView = {
  mimicMode: false,
  consent: null,
  lines: [{ clip: 'hello', intent: 'stall', text: 'Hello?', recorded: false }],
  limits: { clipSeconds: 8, consentSeconds: 20 },
  demo: true,
};

describe('demo desk page helpers', () => {
  it('maps owner and exchange paths into the demo API, and leaves other paths alone', () => {
    expect(demoPath('/api/owner/state')).toBe('/api/demo/owner/state');
    expect(demoPath('/api/owner/report?id=a&tz=UTC')).toBe('/api/demo/owner/report?id=a&tz=UTC');
    expect(demoPath('/exchange/hotspots')).toBe('/api/demo/exchange/hotspots');
    expect(demoPath('/api/sim/call')).toBe('/api/sim/call');
  });

  it('knows a demo address only by demo=1', () => {
    expect(isDemoUrl('?demo=1')).toBe(true);
    expect(isDemoUrl('?demo=0')).toBe(false);
    expect(isDemoUrl('')).toBe(false);
  });

  it('own voice in the demo shows the consent step and the phrases, offers no recording, and says so', () => {
    const html = renderVoice(view, ui);
    expect(html).toContain('Step 1. Consent');
    expect(html).toContain('Step 2. Your phrases');
    expect(html).toContain('Hello?');
    expect(html).toContain('Recording is off in the demo.');
    expect(html).not.toMatch(/data-voice-act="(record|save|confirm)"/);
    expect(html).not.toMatch(/Delete my voice/);
  });

  it('own voice on the real desk still offers Record', () => {
    expect(renderVoice({ ...view, demo: undefined }, ui)).toContain('data-voice-act="record"');
  });

  it('a simulated report draft offers "I filed this report myself" only in the demo, and never links the official page', () => {
    const s = { from: '+14045550155', stir: 'failed' as const };
    const call: CallRecord = { id: 'c', simulated: true, receivedAt: 1_800_000_000_000, holdStartedAt: 1_800_000_000_000, signals: s, recommendation: decide(s), transcript: [], status: 'decided' };
    const draft = buildReport(call, 'UTC');
    const plain = renderReportPanel(draft, {}, { allowMarkFiled: true });
    const inDemo = renderReportPanel(draft, {}, { allowMarkFiled: true, demo: true });
    expect(plain).not.toContain('data-mark-filed');
    expect(inDemo).toContain('data-mark-filed="ftc"');
    expect(inDemo).not.toContain('target="_blank"');
  });
});