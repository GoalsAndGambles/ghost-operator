// The two link guard scenarios in the simulator (Requirement 29.12), simulated and signed for the demo sandbox only.
import { describe, expect, it } from 'vitest';
import { runSimText } from '../../src/server/simulator.js';
import { SIM_SCENARIOS } from '../../src/server/sim-scenarios.js';
import { DEMO_LINK_SECRET } from '../../src/server/demo-links.js';
import { DEMO_APPROVED_DOMAIN, seedDemoState } from '../../src/server/demo-seed.js';
import { assessLink, verifyLinkToken } from '../../src/owner/link-check.js';
import { isApproved } from '../../src/owner/approved-sites.js';

const NOW = 1_800_000_000_000;

function textOf(id: string): string {
  const s = SIM_SCENARIOS.find((x) => x.id === id);
  if (s?.text === undefined) throw new Error('no such text scenario');
  return s.text;
}

describe('simulator link scenarios', () => {
  it('the lookalike tap scenario has a link the check page calls a likely scam, and it cannot be approved', () => {
    const r = runSimText(textOf('text-tap-lookalike'), { secret: DEMO_LINK_SECRET, now: NOW });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.guardedLinks).toHaveLength(1);
    const v = verifyLinkToken(r.value.guardedLinks[0]?.token ?? '', DEMO_LINK_SECRET, NOW);
    expect(v.ok).toBe(true);
    if (!v.ok) return;
    const a = assessLink(v.url);
    expect(a.ok && a.verdict).toBe('scam');
    expect(a.ok && a.canApprove).toBe(false);
  });

  it('the approved site scenario points at the reserved example name the demo sandbox already approved', () => {
    const r = runSimText(textOf('text-approved-link'), { secret: DEMO_LINK_SECRET, now: NOW });
    if (!r.ok) throw new Error('x');
    const v = verifyLinkToken(r.value.guardedLinks[0]?.token ?? '', DEMO_LINK_SECRET, NOW);
    expect(v.ok && new URL(v.url).hostname).toBe(DEMO_APPROVED_DOMAIN);
    expect(DEMO_APPROVED_DOMAIN.endsWith('.example')).toBe(true);
    expect(isApproved(seedDemoState(NOW), DEMO_APPROVED_DOMAIN)).toBe(true);
    const a = assessLink(v.ok ? v.url : '');
    expect(a.ok && a.canApprove).toBe(true);
  });

  it('gives no guarded links when no secret is given, and none for text with no link', () => {
    const none = runSimText(textOf('text-tap-lookalike'));
    expect(none.ok && none.value.guardedLinks).toEqual([]);
    const plain = runSimText('hello there', { secret: DEMO_LINK_SECRET, now: NOW });
    expect(plain.ok && plain.value.guardedLinks).toEqual([]);
  });

  it('every simulator scenario has an eval label', () => {
    for (const s of SIM_SCENARIOS) expect(['real', 'scam'], s.id).toContain(s.label);
  });
});
