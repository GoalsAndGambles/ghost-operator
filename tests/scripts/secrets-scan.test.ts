import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

const SCRIPT = resolve('scripts/secrets-scan.mjs');
// Built at run time so this file holds no key-shaped string for the scanner to flag.
const FAKE_KEY = 'AKIA' + 'QYLPMN5HHHFPZAM2';
const LINE = `export const awsKey = '${FAKE_KEY}';\n`;

const hasGitleaks = spawnSync('gitleaks', ['version'], { encoding: 'utf8' }).status === 0;
if (!hasGitleaks) console.warn('secrets-scan e2e tests are not run: gitleaks is not on PATH');

const dirs: string[] = [];
function git(cwd: string, ...args: string[]) {
  const r = spawnSync('git', ['-c', 'user.email=t@example.test', '-c', 'user.name=t', ...args], { cwd, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${r.stderr}`);
}
function tempRepo(file: string, content: string, commit: boolean): string {
  const dir = mkdtempSync(join(tmpdir(), 'secrets-scan-'));
  dirs.push(dir);
  git(dir, 'init', '-q');
  writeFileSync(join(dir, 'README.md'), 'clean\n');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'init');
  mkdirSync(dirname(join(dir, file)), { recursive: true });
  writeFileSync(join(dir, file), content);
  if (commit) {
    git(dir, 'add', '-A');
    git(dir, 'commit', '-q', '-m', 'add file');
  }
  return dir;
}
function run(cwd: string, env: Record<string, string> = {}) {
  return spawnSync(process.execPath, [SCRIPT], { cwd, encoding: 'utf8', env: { ...process.env, RENDER: '', ...env } });
}

afterAll(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});

// Each test spawns git and gitleaks several times, which is slow under a loaded gate.
const TIMEOUT = 60_000;

// Skipped by a runtime check, with a reason printed above, only when gitleaks is not on PATH.
describe.skipIf(!hasGitleaks)('secrets-scan.mjs with the real gitleaks', () => {
  it('exits 1 for a fake AWS key committed in a temporary repo', () => {
    const r = run(tempRepo('src/config.ts', LINE, true));
    expect(r.status).toBe(1);
  }, TIMEOUT);

  it('exits 1 for a fake AWS key that is not committed yet', () => {
    const r = run(tempRepo('src/config.ts', LINE, false));
    expect(r.status).toBe(1);
  }, TIMEOUT);

  it('exits 0 for a clean temporary repo', () => {
    const r = run(tempRepo('src/config.ts', "export const x = 1;\n", true));
    expect(r.status).toBe(0);
  }, TIMEOUT);

  it('the allowlist is narrow: the fake key inside tests/owner/push.test.ts is still caught', () => {
    expect(run(tempRepo('tests/owner/push.test.ts', LINE, true)).status).toBe(1);
    expect(run(tempRepo('tests/owner/push.test.ts', LINE, false)).status).toBe(1);
  }, TIMEOUT);

  it('the allowlist is narrow: the fake key inside playwright.config.ts is still caught', () => {
    expect(run(tempRepo('playwright.config.ts', LINE, true)).status).toBe(1);
  }, TIMEOUT);

  it('the real fixture values stay allowed only at their own path', () => {
    // Built at run time so this file does not hold the allowlisted value itself.
    const auth = `const KEYS = { auth: '${'tBHItJI5svb' + 'pez7KI4CCXg'}' };\n`;
    expect(run(tempRepo('tests/owner/push.test.ts', auth, true)).status).toBe(0);
    expect(run(tempRepo('src/other.ts', auth, true)).status).toBe(1);
  }, TIMEOUT);
});
