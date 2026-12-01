import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Patterns are built from code points so this file never matches itself.
const lead = String.fromCharCode(0xc3);
const continuation = '[' + String.fromCharCode(0x80) + '-' + String.fromCharCode(0xbf) + ']';
const euroLead = String.fromCharCode(0xe2) + String.fromCharCode(0x20ac);
const PATTERN = new RegExp(lead + continuation + '|' + euroLead);

const DIRS = ['src', 'tests', 'e2e', 'scripts', 'docs'];
const TEXT = /\.(ts|tsx|js|mjs|cjs|json|md|html|css|txt|yml|yaml)$/;

export function findDoubleEncoding(text: string): number[] {
  const hits: number[] = [];
  text.split(/\r?\n/).forEach((line, i) => {
    if (PATTERN.test(line)) hits.push(i + 1);
  });
  return hits;
}

function trackedTextFiles(): string[] {
  const out = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' });
  return out
    .split('\0')
    .filter(Boolean)
    .filter((f) => TEXT.test(f))
    .filter((f) => DIRS.some((d) => f.startsWith(d + '/')) || /^[^/]+\.html$/.test(f));
}

describe('no double-encoded text (mojibake) in tracked files', () => {
  it('detects the known bad sequences', () => {
    const bad = 'https://b' + lead + String.fromCharCode(0xbc) + 'cher.example/';
    const euro = 'x ' + euroLead + String.fromCharCode(0x201c) + ' y';
    expect(findDoubleEncoding(bad)).toEqual([1]);
    expect(findDoubleEncoding('ok\n' + euro)).toEqual([2]);
    expect(findDoubleEncoding('https://b' + String.fromCharCode(0xfc) + 'cher.example/')).toEqual([]);
  });

  it('finds none in src, tests, e2e, scripts, docs and root HTML', () => {
    const problems: string[] = [];
    for (const f of trackedTextFiles()) {
      for (const n of findDoubleEncoding(readFileSync(f, 'utf8'))) problems.push(f + ':' + n);
    }
    expect(problems).toEqual([]);
  });
});
