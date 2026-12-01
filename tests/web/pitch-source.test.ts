// What the pitch page is allowed to be made of (Requirement 26.14, 26.15). These tests read the
// source files, so a later edit that adds an outside script, font, sound or video, or that loosens the
// Content Security Policy, fails the gate.
import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CSP } from '../../src/server/security-headers.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const DIR = join(ROOT, 'src', 'web', 'pitch');
const files = readdirSync(DIR).filter((f) => /\.(ts|css)$/.test(f));
const read = (f: string): string => readFileSync(join(DIR, f), 'utf8');
const PAGE = readFileSync(join(ROOT, 'pitch.html'), 'utf8');

describe('pitch page source', () => {
  it('has the files the design names', () => {
    for (const f of ['scenes.ts', 'player.ts', 'render.ts', 'sim.ts', 'main.ts', 'pitch.css']) expect(files).toContain(f);
  });

  it('keeps the Content Security Policy exactly as it was', () => {
    expect(CSP).toBe(
      "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; " +
        "base-uri 'none'; form-action 'self'; object-src 'none'",
    );
  });

  it('loads one local module script, and nothing from outside', () => {
    expect((PAGE.match(/<script\b/g) ?? []).length).toBe(1);
    expect(PAGE).toContain('<script type="module" src="/src/web/pitch/main.ts"></script>');
    expect(PAGE).not.toMatch(/https?:\/\//);
    expect(PAGE).not.toMatch(/<link[^>]+rel="stylesheet"/);
    expect((PAGE.match(/<h1/g) ?? []).length).toBe(0);
  });

  it('has no URL, outside font, sound, video or image in any pitch source file', () => {
    for (const f of files) {
      const s = read(f);
      expect(s, f).not.toMatch(/https?:\/\//);
      expect(s, f).not.toMatch(/@font-face|@import|url\(/);
      expect(s, f).not.toMatch(/<audio|<video|<img|<iframe|new Audio\(|AudioContext|speechSynthesis|\.mp3|\.mp4|\.wav|\.webm/);
    }
  });

  it('calls only the simulator API, and only from sim.ts', () => {
    for (const f of files) {
      const s = read(f);
      if (f === 'sim.ts') {
        const paths = [...s.matchAll(/'(\/[^']*)'/g)].map((m) => m[1] ?? '');
        for (const p of paths) expect(p.startsWith('/api/sim/'), p).toBe(true);
        expect(s).toContain("'/api/sim/scenarios'");
      } else {
        expect(s, f).not.toMatch(/\bfetch\(|XMLHttpRequest|WebSocket|sendBeacon|EventSource/);
      }
    }
  });

  it('holds no decision, reason or call line of its own: no engine, no simulator server import', () => {
    for (const f of files) {
      const s = read(f);
      expect(s, f).not.toMatch(/^import (?!type)[^\n]*from '\.\.\/\.\.\/engine/m);
      expect(s, f).not.toMatch(/^import (?!type)[^\n]*from '\.\.\/\.\.\/server\/(simulator|sim-scenarios)\.js'/m);
      expect(s, f).not.toMatch(/runSimCall|runSimText|decide\(/);
    }
  });

  it('has no em dash, no "calling from", and names no outside product', () => {
    for (const f of [...files, '../../../pitch.html']) {
      const s = f === '../../../pitch.html' ? PAGE : read(f);
      expect(s, f).not.toMatch(/[\u2014\u2013]/);
      expect(s, f).not.toMatch(/calling from/i);
      expect(s, f).not.toMatch(/\b(Alexa|doorbell|camera)\b/);
      // Ring and Amazon: only the one marked idea sentence in render.ts (Requirement 26.22).
      const without = f === 'render.ts' ? s.replace(/Idea, not built:[^\n]*Ghost Operator uses no Ring or Amazon data today\./, '') : s;
      expect(without, f).not.toMatch(/\b(Ring|Amazon)\b/);
      if (f === 'render.ts') expect(s.match(/Idea, not built:/g)?.length).toBe(1);
    }
  });

  it('flashes slower than 3 times a second: every blink or flicker period is 0.4 s or longer', () => {
    const css = read('pitch.css');
    for (const m of css.matchAll(/animation:[^;]*?([\d.]+)s[^;]*infinite/g)) {
      expect(Number(m[1]), m[0]).toBeGreaterThanOrEqual(0.4);
    }
  });

  it('turns every animation and transition off for reduced motion', () => {
    const css = read('pitch.css');
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)/);
    expect(css).toMatch(/animation: none !important/);
  });

  it('is linked from the home page and the simulator page', () => {
    expect(read('main.ts')).toContain('Ghost Operator');
    expect(readFileSync(join(ROOT, 'src', 'web', 'main.ts'), 'utf8')).toContain('href="/pitch.html">Watch the 2 minute pitch<');
    expect(readFileSync(join(ROOT, 'src', 'web', 'simulator', 'main.ts'), 'utf8')).toContain('href="/pitch.html"');
  });

  it('is a Vite page input', () => {
    expect(readFileSync(join(ROOT, 'vite.config.ts'), 'utf8')).toContain('pitch.html');
  });
});
