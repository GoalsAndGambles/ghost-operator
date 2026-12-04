// Requirement 45: one light, senior-first look, and the simulator answers first. Presentation only: these tests read the real
// render functions and the real style files, and change no decision.
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { runSimCall, type SimCallInput } from '../../src/server/simulator.js';
import { SIM_SCENARIOS } from '../../src/server/sim-scenarios.js';
import { nextStepFor, renderResultTop, renderVerdict, renderVerdictDetails } from '../../src/web/simulator/render.js';
import { NOW } from '../helpers/owner-fixtures.js';

function input(id: string): SimCallInput {
  const s = SIM_SCENARIOS.find((x) => x.id === id);
  if (s?.call === undefined) throw new Error('missing scenario ' + id);
  return s.call;
}

const WEB = join(__dirname, '..', '..', 'src', 'web');
function cssFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? cssFiles(p) : n.endsWith('.css') ? [p] : [];
  });
}

describe('every style file is light and sans (45.1)', () => {
  const files = cssFiles(WEB);

  it('finds the style files', () => {
    expect(files.length).toBeGreaterThanOrEqual(8);
  });

  it('has no serif font and no near-black page color in any of them', () => {
    for (const f of files) {
      const css = readFileSync(f, 'utf8');
      expect(css, f).not.toMatch(/georgia|times new roman|garamond|palatino/i);
      expect(css.replace(/sans-serif/gi, ''), f).not.toMatch(/\bserif\b/i);
      for (const dark of ['#080c09', '#0b120d', '#0b130e', '#111a14', '#172219', '#0a1b17']) expect(css.toLowerCase(), f + ' ' + dark).not.toContain(dark);
    }
  });

  it('puts the light tokens in :root, the way the steering says', () => {
    const css = readFileSync(join(WEB, 'shared', 'switchboard.css'), 'utf8');
    const root = /:root\s*\{[^}]*\}/.exec(css)?.[0] ?? '';
    expect(root).toContain('--bg: #f4f8ff');
    expect(root).toContain('--panel: #ffffff');
    expect(root).toContain('--text: #14233f');
    expect(root).toContain('--muted: #33415a');
    expect(root).toContain('--green: #1d4ed8');
    expect(root).toContain('--green-bright: #15803d');
    expect(root).toContain('--amber: #8a5a00');
    expect(root).toContain('--scam: #b4402f');
    expect(css).toMatch(/html\s*\{\s*font-size:\s*18px/);
  });

  it('loads no font from another host', () => {
    for (const f of files) expect(readFileSync(f, 'utf8'), f).not.toMatch(/@font-face|fonts\.googleapis|url\(\s*['"]?https?:/i);
  });
});

describe('the simulator result answers first (45.5)', () => {
  const hard = runSimCall(input('hard-scam'), NOW, 'light-theme');
  const real = runSimCall(input('real-sounding'), NOW, 'light-theme');
  const text = (html: string): string => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');

  it('the first screen has the lamp, the verdict word, the ghost line, one line of why and one next step', () => {
    const html = renderResultTop(hard, 'hard-scam');
    expect(html).toContain('class="lamp ');
    expect(html).toContain('id="verdict-word">Blocked<');
    expect(html).toContain('class="guide-line"');
    expect(html).toContain('class="why-line"');
    expect((html.match(/<button/g) ?? []).length).toBe(1);
    expect(html).toContain('class="next-step"');
  });

  it('keeps everything long out of the first screen', () => {
    const t = text(renderResultTop(hard, 'hard-scam'));
    for (const hidden of ['Engine decision', 'What we found', 'Why', 'Missing signals', 'grounding check']) expect(t).not.toContain(hidden);
    expect(text(renderVerdictDetails(hard, 'hard-scam'))).toContain('Engine decision: Block');
  });

  it('shows the same words as the full verdict, with no second verdict word', () => {
    expect(renderVerdictDetails(hard, 'hard-scam')).not.toContain('verdict-word');
    const full = renderVerdict(hard, 'hard-scam');
    expect(full).toContain('id="verdict-word">Blocked<');
    expect(full).toContain('Engine decision: Block');
  });

  it('the next step is the report when there is one, the review card while held, and another caller otherwise', () => {
    expect(hard.report).toBeDefined();
    expect(nextStepFor(hard)).toEqual({ kind: 'report', label: 'Report ready, tap to file' });
    expect(real.report).toBeUndefined();
    expect(nextStepFor(real).kind).toBe('card');
    const decided = { ...real, call: { ...real.call, decided: { action: 'voicemail' as const, at: NOW, source: 'owner' as const } } };
    expect(nextStepFor(decided).kind).toBe('another');
  });

  it('escapes the why line', () => {
    const odd = { ...hard, decision: { ...hard.decision, reasons: ['<img src=x onerror=alert(1)>'] } };
    const html = renderResultTop(odd);
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;img');
  });
});
