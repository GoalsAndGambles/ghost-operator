import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const yaml = readFileSync('render.yaml', 'utf8');
const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { scripts: Record<string, string> };

function keys(): string[] {
  return [...yaml.matchAll(/^\s+- key: (\S+)$/gm)].map((m) => m[1] ?? '');
}

describe('render.yaml (deploy prep, nothing is deployed)', () => {
  it('describes one free web service with the agreed commands and health check', () => {
    expect(yaml.match(/^\s+- type: /gm)).toHaveLength(1);
    expect(yaml).toMatch(/^\s+- type: web$/m);
    expect(yaml).toMatch(/^\s+plan: free$/m);
    expect(yaml).toMatch(/^\s+buildCommand: npm ci && npm run build$/m);
    expect(yaml).toMatch(/^\s+startCommand: npm start$/m);
    expect(yaml).toMatch(/^\s+healthCheckPath: \/health$/m);
    expect(yaml).toMatch(/^\s+autoDeployTrigger: "off"$/m);
  });

  it('keeps the gate as a pre-deploy line that is off on the free plan', () => {
    expect(yaml).toMatch(/^\s+# preDeployCommand: npm run gate$/m);
    expect(yaml).not.toMatch(/^\s+preDeployCommand:/m);
  });

  it('lists variable names only, each set in the dashboard, with no value anywhere', () => {
    const names = keys();
    expect(names.length).toBeGreaterThan(10);
    expect(yaml.match(/^\s+sync: false$/gm)).toHaveLength(names.length);
    expect(yaml).not.toMatch(/^\s+value:/m);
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
