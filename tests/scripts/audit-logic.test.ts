import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { classifyAudit, decideNext, runAuditWithRetries, MAX_TRIES } from '../../scripts/audit-logic.mjs';

const CLEAN = { exitCode: 0, stdout: 'found 0 vulnerabilities', stderr: '' };
const VULN = {
  exitCode: 1,
  stdout: 'vite  <=5.0\nSeverity: high\n1 high severity vulnerability\nTo address all issues, run: npm audit fix',
  stderr: '',
};
const RESET = { exitCode: 1, stdout: '', stderr: 'npm error code ECONNRESET\nnpm error network aborted' };
const ENDPOINT = { exitCode: 1, stdout: '', stderr: 'npm error audit endpoint returned an error' };

describe('classifyAudit', () => {
  it('clean exit is clean', () => {
    expect(classifyAudit(CLEAN)).toBe('clean');
  });
  it('a high severity advisory is vulnerable', () => {
    expect(classifyAudit(VULN)).toBe('vulnerable');
  });
  it('ECONNRESET is a network error', () => {
    expect(classifyAudit(RESET)).toBe('network_error');
  });
  it('"audit endpoint returned an error" is a network error', () => {
    expect(classifyAudit(ENDPOINT)).toBe('network_error');
  });
  it('an advisory wins over network words in the same output', () => {
    expect(classifyAudit({ exitCode: 1, stdout: VULN.stdout, stderr: 'npm warn network retry ECONNRESET' })).toBe('vulnerable');
  });
  it('a failure with no known reason is not retried and not passed', () => {
    expect(classifyAudit({ exitCode: 1, stdout: '', stderr: 'something odd' })).toBe('other_failure');
  });
  it('a process that could not start is other_failure', () => {
    expect(classifyAudit({ exitCode: null, stdout: '', stderr: '' })).toBe('other_failure');
  });
});

describe('decideNext', () => {
  it('passes only on clean', () => {
    expect(decideNext(['clean'])).toEqual({ next: 'pass' });
  });
  it('retries a network error while tries remain', () => {
    expect(decideNext(['network_error'])).toEqual({ next: 'retry' });
    expect(decideNext(['network_error', 'network_error'])).toEqual({ next: 'retry' });
  });
  it('fails on network after 3 tries', () => {
    expect(decideNext(['network_error', 'network_error', 'network_error']).next).toBe('fail_network');
  });
  it('fails at once on a vulnerability, never retries', () => {
    expect(decideNext(['vulnerable'])).toEqual({ next: 'fail_vulnerable' });
    expect(decideNext(['network_error', 'vulnerable'])).toEqual({ next: 'fail_vulnerable' });
  });
  it('fails at once on an unknown failure', () => {
    expect(decideNext(['other_failure']).next).toBe('fail_other');
  });
  it('passes after a network error then a clean run', () => {
    expect(decideNext(['network_error', 'clean'])).toEqual({ next: 'pass' });
  });
  it('MAX_TRIES is 3', () => {
    expect(MAX_TRIES).toBe(3);
  });
});

describe('runAuditWithRetries', () => {
  const noWait = async (): Promise<void> => undefined;
  it('retries on network errors and then passes', async () => {
    const results = [RESET, ENDPOINT, CLEAN];
    let calls = 0;
    const r = await runAuditWithRetries(() => results[calls++]!, noWait);
    expect(r.code).toBe(0);
    expect(calls).toBe(3);
  });
  it('exits 1 with a plain message when the network stays down', async () => {
    let calls = 0;
    const r = await runAuditWithRetries(() => (calls++, RESET), noWait);
    expect(r.code).toBe(1);
    expect(calls).toBe(3);
    expect(r.message).toMatch(/did NOT run/);
  });
  it('exits 1 on a real advisory without retrying', async () => {
    let calls = 0;
    const r = await runAuditWithRetries(() => (calls++, VULN), noWait);
    expect(r.code).toBe(1);
    expect(calls).toBe(1);
  });
});

describe('properties', () => {
  const kind = fc.constantFrom('clean', 'vulnerable', 'network_error', 'other_failure');
  it('pass is never returned when any run was vulnerable or the last run was not clean', () => {
    fc.assert(
      fc.property(fc.array(kind, { minLength: 1, maxLength: 5 }), (kinds) => {
        const d = decideNext(kinds);
        if (d.next === 'pass') {
          expect(kinds[kinds.length - 1]).toBe('clean');
          expect(kinds).not.toContain('vulnerable');
        }
      }),
    );
  });
  it('any output that mentions a high severity advisory is never network_error or clean', () => {
    fc.assert(
      fc.property(fc.string(), fc.string(), (a, b) => {
        const out = classifyAudit({ exitCode: 1, stdout: a + '\n1 high severity vulnerability\n' + b, stderr: 'ECONNRESET' });
        expect(out).toBe('vulnerable');
      }),
    );
  });
  it('a non-zero exit is never clean', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 255 }), fc.string(), fc.string(), (code, o, e) => {
        expect(classifyAudit({ exitCode: code, stdout: o, stderr: e })).not.toBe('clean');
      }),
    );
  });
});
