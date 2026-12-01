import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const rawYaml = readFileSync('render.yaml', 'utf8');
const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { scripts: Record<string, string> };

function keysOf(yaml: string): string[] {
  return [...yaml.matchAll(/^\s+- key: (\S+)$/gm)].map((m) => m[1] ?? '');
}

// A fresh clone on Windows checks files out with CRLF (core.autocrlf). The checks run on both.
const variants: readonly (readonly [string, string])[] = [['LF', rawYaml.replace(/\r\n/g, '\n')], ['CRLF', rawYaml.replace(/\r?\n/g, '\r\n')]];

describe.each(variants)('render.yaml, %s line endings (deploy prep, nothing is deployed)', (_name, yaml) => {
  const keys = (): string[] => keysOf(yaml);
  it('describes one free web service with the agreed commands and health check', () => {
    expect(yaml.match(/^\s+- type: /gm)).toHaveLength(1);
    expect(yaml).toMatch(/^\s+- type: web$/m);
    expect(yaml).toMatch(/^\s+plan: free$/m);
    expect(yaml).toMatch(/^\s+buildCommand: npm ci && npm run gate$/m);
    expect(yaml).toMatch(/^\s+startCommand: npm start$/m);
    expect(yaml).toMatch(/^\s+healthCheckPath: \/health$/m);
    expect(yaml).toMatch(/^\s+autoDeployTrigger: "off"$/m);
  });

  it('runs the gate as the build command, because the free plan has no pre-deploy step', () => {
    expect(yaml).toMatch(/^\s+buildCommand: npm ci && npm run gate$/m);
    expect(pkg.scripts['gate']).toContain('npm run build');
    expect(yaml).not.toMatch(/^\s+preDeployCommand:/m);
    expect(yaml).toMatch(/pre-deploy command only on paid/);
  });

  it('names the variables the live call path needs', () => {
    for (const name of ['OWNER_PHONE_NUMBER', 'HOLD_KEYPRESS', 'DECOY_MODE', 'HOLD_MUSIC_URL', 'MIMIC_MODE', 'VOICE_DATA_DIR', 'GHOST_OPERATOR_NUMBER', 'PUBLIC_BASE_URL', 'TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN']) {
      expect(keys(), name).toContain(name);
    }
  });

  it('lists variable names only, each set in the dashboard, except TRUST_PROXY which is the plain value on', () => {
    const names = keys();
    expect(names.length).toBeGreaterThan(10);
    expect(yaml.match(/^\s+sync: false$/gm)).toHaveLength(names.length - 1);
    expect(yaml.match(/^[ \t]+value:[^\r\n]*$/gm)).toEqual(['        value: "on"']);
    expect(yaml).toMatch(/- key: TRUST_PROXY\r?\n\s+value: "on"/);
    expect(names).toEqual(expect.arrayContaining(['RETENTION_DAYS', 'TRUST_PROXY']));
    expect(yaml).not.toMatch(/generateValue/);
    expect(new Set(names).size).toBe(names.length);
  });

  it('only names variables the code reads', () => {
    const source = readdirSync('src', { recursive: true, encoding: 'utf8' })
      .filter((f) => f.endsWith('.ts'))
      .map((f) => readFileSync('src/' + f, 'utf8'))
      .join('\n');
    for (const name of keys()) expect(source, name).toContain(name);
  });

  it('the start and e2e scripts exist, and the gate does not run e2e', () => {
    expect(pkg.scripts['start']).toContain('src/server/index.ts');
    expect(pkg.scripts['e2e']).toContain('playwright test');
    expect(pkg.scripts['gate']).not.toContain('e2e');
    expect(pkg.scripts['gate']).not.toContain('playwright');
  });

  it('has no em dashes', () => {
    expect(yaml).not.toMatch(/[\u2014\u2013]/);
  });
});
