import { describe, expect, it } from 'vitest';
import { decideSecretsScan } from '../../scripts/secrets-scan-logic.mjs';

const RENDER_LINE = 'secrets scan: NOT RUN on Render (gitleaks not installed); it runs in the local gate';

describe('secrets scan decision', () => {
  it('passes when gitleaks ran and found nothing', () => {
    const r = decideSecretsScan({ installed: true, exitCodes: [0, 0], render: undefined });
    expect(r.code).toBe(0);
  });

  it('fails when any scan found a leak (exit 1)', () => {
    expect(decideSecretsScan({ installed: true, exitCodes: [0, 1], render: undefined }).code).toBe(1);
    expect(decideSecretsScan({ installed: true, exitCodes: [1, 0], render: 'true' }).code).toBe(1);
  });

  it('fails closed when gitleaks itself errored (any other nonzero code or no code)', () => {
    expect(decideSecretsScan({ installed: true, exitCodes: [126], render: undefined }).code).toBe(1);
    expect(decideSecretsScan({ installed: true, exitCodes: [null], render: undefined }).code).toBe(1);
  });

  it('on Render with gitleaks missing prints the one plain line and exits 0', () => {
    const r = decideSecretsScan({ installed: false, exitCodes: [], render: 'true' });
    expect(r).toEqual({ code: 0, message: RENDER_LINE });
  });

  it('anywhere else with gitleaks missing explains how to install and exits 1', () => {
    for (const render of [undefined, '', 'false', 'TRUE', '1']) {
      const r = decideSecretsScan({ installed: false, exitCodes: [], render });
      expect(r.code).toBe(1);
      expect(r.message).toContain('winget install gitleaks');
      expect(r.message).toContain('brew install gitleaks');
    }
  });

  it('never uses an em dash in its messages', () => {
    const cases = [
      decideSecretsScan({ installed: true, exitCodes: [0], render: undefined }),
      decideSecretsScan({ installed: true, exitCodes: [1], render: undefined }),
      decideSecretsScan({ installed: false, exitCodes: [], render: undefined }),
      decideSecretsScan({ installed: false, exitCodes: [], render: 'true' }),
    ];
    for (const c of cases) expect(c.message).not.toContain('\u2014');
  });
});
