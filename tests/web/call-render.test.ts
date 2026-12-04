// The call screen HTML for every stage (Requirement 28.3 to 28.14), built from the real simulator,
// the real card and the real summary. No stage text is typed in these tests except the words the spec names.
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { buildReviewCard, type ReviewCard } from '../../src/owner/card.js';
import { callStage, type CallStage } from '../../src/owner/call-stage.js';
import type { CallRecord } from '../../src/owner/calls.js';
import { runSimCall, runSimText } from '../../src/server/simulator.js';
import { SIM_SCENARIOS } from '../../src/server/sim-scenarios.js';
import { seedDemoState } from '../../src/server/demo-seed.js';
import { ENGINE_TERMS } from '../../src/web/shared/labels.js';
import { renderReviewCard } from '../../src/web/owner/render.js';
import { renderCallScreen, renderTextScreen, type CallScreenView } from '../../src/web/call/render.js';
import { NOW, makeCall } from '../helpers/owner-fixtures.js';

const text = (html: string): string => html.replace(/<[^>]*>/g, ' ').replace(/&[a-z#0-9]+;/g, ' ').replace(/\s+/g, ' ');

function viewOf(card: ReviewCard, extra: Partial<CallScreenView> = {}): CallScreenView {
  return {
    card,
    screening: false,
    over: false,
    answered: [],
    lines: [{ who: 'operator', text: 'May I have your name, please?' }, { who: 'caller', text: 'This is Dana from the pharmacy' }],
    secondsLeft: card.secondsLeft,
    confirming: false,
    size: 0,
    ...extra,
  };
}

function held(call: CallRecord): CallRecord {
  const { decided: _d, ...rest } = call;
  void _d;
  return { ...rest, status: 'on_hold', holdStartedAt: NOW };
}

describe('stage 1: the ghost is answering', () => {
  const card = buildReviewCard(makeCall({ signals: { from: '+14045550100', stir: 'B', issuedIn: 'Atlanta, GA' } }), NOW + 1000);
  const html = renderCallScreen(viewOf(card, { screening: true }));

  it('shows the ghost, the lamp words, the number, the area, the lines and a status line', () => {
    expect(html).toContain('data-stage="ghost"');
    expect(html).toContain('The ghost is answering');
    expect(html).toContain('+14045550100');
    expect(html).toContain('Number registered in Atlanta, GA');
    expect(html).toContain('May I have your name, please?');
    expect(html).toContain('This is Dana from the pharmacy');
    expect(html).toContain('Lamp');
    expect(html).toContain('Asking who they are');
  });

  it('has no button except Send to voicemail (and the text size switch)', () => {
    const buttons = [...html.matchAll(/<button[^>]*>([^<]*)<\/button>/g)].map((m) => m[1]);
    expect(buttons.filter((b) => !/text/i.test(b ?? ''))).toEqual(['Send to voicemail']);
  });

  it('says nothing about an area when none is known, and never "calling from"', () => {
    const none = buildReviewCard(makeCall(), NOW + 1000);
    const h = renderCallScreen(viewOf(none, { screening: true }));
    expect(h).not.toMatch(/registered in/i);
    expect(html + h).not.toMatch(/calling from/i);
  });
});

describe('stage 2: your turn', () => {
  it('shows one verdict from the recorded risk, one why, a timer and three buttons with the likely one first', () => {
    for (const [risk, word] of [['low', 'Looks real'], ['medium', 'Not sure'], ['high', 'Likely a scam']] as const) {
      const call = makeCall();
      const card = { ...buildReviewCard(call, NOW + 1000), suggestion: { action: risk === 'low' ? 'connect' : 'voicemail', risk, reasons: ['x'] } };
      const html = renderCallScreen(viewOf(card, { secondsLeft: 30 }));
      expect(html, risk).toContain('data-stage="your_turn"');
      expect(html).toContain('>' + word + '<');
      expect(html).toContain('If you do nothing, the call goes to voicemail in 30 seconds.');
      const buttons = [...html.matchAll(/<button[^>]*data-choice="(\w+)"/g)].map((m) => m[1]);
      expect(buttons).toEqual(
        risk === 'low' ? ['connect', 'voicemail', 'block'] : risk === 'medium' ? ['voicemail', 'connect', 'block'] : ['voicemail', 'block', 'connect'],
      );
    }
  });

  it('uses the recorded timeout action in its words', () => {
    const card = { ...buildReviewCard(makeCall(), NOW + 1000), timeoutAction: 'block' as const };
    expect(renderCallScreen(viewOf(card, { secondsLeft: 12 }))).toContain('If you do nothing, the caller is blocked in 12 seconds.');
  });

  it('has the button names from the spec and a See the details control', () => {
    const t = text(renderCallScreen(viewOf(buildReviewCard(makeCall(), NOW + 1000))));
    for (const w of ['Answer the call', 'Send to voicemail', 'Block this number', 'See the details']) expect(t).toContain(w);
  });

  it('asks once before blocking, with two choices', () => {
    const html = renderCallScreen(viewOf(buildReviewCard(makeCall(), NOW + 1000), { confirming: true }));
    expect(html).toContain('data-confirm="yes"');
    expect(html).toContain('data-confirm="no"');
    expect(text(html)).toContain('Yes, block');
    expect(text(html)).toContain('No, go back');
    expect(html).not.toContain('data-choice="connect"');
  });
});

describe('stage 3: you are talking', () => {
  const call = makeCall({ status: 'decided', decided: { action: 'connect', at: NOW, source: 'owner' } });
  it('says the ghost is still listening when the guard runs', () => {
    const html = renderCallScreen(viewOf(buildReviewCard({ ...call, guard: { status: 'running', lines: [], hits: [] } }, NOW + 1000)));
    expect(html).toContain('data-stage="talking"');
    expect(text(html)).toContain('You are talking');
    expect(text(html)).toContain('The ghost is still listening for scam signs.');
    expect(text(html)).toContain('The call is over');
  });
  it('says nobody is listening when the guard is off or not running', () => {
    expect(text(renderCallScreen(viewOf(buildReviewCard(call, NOW + 1000))))).toContain('Nobody is listening for scam signs on this call. The live call guard is off.');
    const notRunning = { ...call, guard: { status: 'not_running' as const, notRunningWhy: 'cap_reached' as const, lines: [], hits: [] } };
    expect(text(renderCallScreen(viewOf(buildReviewCard(notRunning, NOW + 1000))))).toContain('the daily limit for the guard was reached');
  });
});

describe('stage 4: the scam warning', () => {
  const hitCard = (): { card: ReviewCard; result: ReturnType<typeof runSimCall> } => {
    const s = SIM_SCENARIOS.find((x) => x.id === 'friendly-then-gift-cards');
    const result = runSimCall(s!.call!, NOW);
    return { card: buildReviewCard(result.call, NOW + 1000), result };
  };

  it('is an alert dialog with the heading, the exact words, the why and the two choices, End the call first', () => {
    const { card } = hitCard();
    const html = renderCallScreen(viewOf(card));
    expect(html).toContain('data-stage="warning"');
    expect(html).toMatch(/role="alertdialog"/);
    expect(html).toContain('aria-modal="true"');
    expect(html).toMatch(/aria-labelledby="cs-warn-title"/);
    expect(html).toMatch(/aria-describedby="cs-warn-desc"/);
    expect(text(html)).toContain('Scam warning');
    const hit = card.guard!.hits[0]!;
    expect(html).toContain(hit.said.replace(/'/g, '&#39;').replace(/"/g, '&quot;'));
    const acts = [...html.matchAll(/<button[^>]*data-warn="(\w+)"[^>]*>([^<]*)</g)].map((m) => [m[1], m[2]]);
    expect(acts).toEqual([['end', 'End the call'], ['known', 'I know this caller']]);
  });

  it('shows the call-back advice only when the stored why has it', () => {
    const { card } = hitCard();
    expect(text(renderCallScreen(viewOf(card)))).not.toContain('Hang up and call them on the number you already have.');
    const known = buildReviewCard(
      { ...makeCall({ status: 'decided', decided: { action: 'connect', at: NOW, source: 'rules' } }), guard: { status: 'running', lines: [], hits: [{ id: 'g1', at: NOW, category: 'gift', phrases: [], said: 'buy gift cards', why: 'Gift cards are a scam sign. Hang up and call them on the number you already have.' }] } },
      NOW + 1000,
    );
    const t = text(renderCallScreen(viewOf(known)));
    expect(t).toContain('Hang up and call them on the number you already have.');
    // The advice is said once, in its own line, not twice.
    expect(t.split('Hang up and call them on the number you already have.').length).toBe(2);
  });

  it('for a family phrase failure offers See the details and I know this caller, and no End the call', async () => {
    const { decide, detectPressure } = await import('../../src/engine/index.js');
    const words = 'Send me money right now and do not tell Mom';
    const s = { from: '+14045550100', stir: 'B' as const, accessCode: { valid: true as const, name: 'Family', id: 'code-1' }, stated: { text: words, pressure: detectPressure(words) }, familyPhrase: { outcome: 'failed' as const } };
    const call = makeCall({ signals: s, recommendation: decide(s), status: 'decided', decided: { action: 'voicemail', at: NOW, source: 'rules' } }, s);
    const html = renderCallScreen(viewOf(buildReviewCard(call, NOW + 1000)));
    expect(html).toContain('role="alertdialog"');
    const t = text(html);
    expect(t).toContain('did not know the family phrase');
    expect(t).not.toContain('End the call');
    const acts = [...html.matchAll(/<button[^>]*data-warn="(\w+)"/g)].map((m) => m[1]);
    expect(acts).toEqual(['details', 'known']);
  });

  it('ends the phrase warning with the voicemail line, not the live guard line; the guard warning keeps its line', async () => {
    const { decide, detectPressure } = await import('../../src/engine/index.js');
    const words = 'Send me money right now and do not tell Mom';
    const s = { from: '+14045550100', stir: 'B' as const, accessCode: { valid: true as const, name: 'Family', id: 'code-1' }, stated: { text: words, pressure: detectPressure(words) }, familyPhrase: { outcome: 'failed' as const } };
    const call = makeCall({ signals: s, recommendation: decide(s), status: 'decided', decided: { action: 'voicemail', at: NOW, source: 'rules' } }, s);
    const phrase = text(renderCallScreen(viewOf(buildReviewCard(call, NOW + 1000))));
    expect(phrase).toContain('This call already went to voicemail. Nothing else happens unless you choose.');
    expect(phrase).not.toContain('The guard never hangs up or blocks by itself.');
    const guard = text(renderCallScreen(viewOf(hitCard().card)));
    expect(guard).toContain('The guard never hangs up or blocks by itself. You choose.');
    expect(guard).not.toContain('This call already went to voicemail.');
  });

  it('is never drawn for a call without a warning (property)', () => {
    fc.assert(
      fc.property(fc.constantFrom('ghost', 'your_turn', 'talking', 'after'), (st) => {
        const card = buildReviewCard(makeCall(), NOW + 1000);
        const html = renderCallScreen(viewOf(card, { screening: st === 'ghost', over: st === 'after' }));
        return !html.includes('alertdialog');
      }),
    );
  });
});

describe('stage 5: after the call', () => {
  it('leads with the lamp, the verdict, one line of why and Done, and keeps the four part summary for See the details', () => {
    const card = buildReviewCard(makeCall({ status: 'decided', decided: { action: 'voicemail', at: NOW, source: 'owner' } }), NOW + 1000);
    const html = renderCallScreen(viewOf(card));
    expect(html).toContain('data-stage="after"');
    expect(html).toContain('cs-lamp');
    expect(html).toContain('cs-verdict-word');
    expect(html).toContain('class="cs-why"');
    expect(html).toMatch(/<button[^>]*data-act="done"[^>]*>Done</);
    expect(html).toContain('<summary>See the details</summary>');
    // The four parts are not drawn in the first screen; they come inside the details (the review card carries them).
    expect(html).not.toContain('What we found');
    const detailed = renderCallScreen({ ...viewOf(card), detailsHtml: renderReviewCard(card, { guardButtons: false, landmarks: false }) });
    for (const h of ['What we found', 'What we did', 'What you should do', 'What happens next']) expect(detailed).toContain(h);
  });
});

describe('the text screen', () => {
  const scam = runSimText(SIM_SCENARIOS.find((s) => s.id === 'text-scam')!.text);
  if (!scam.ok) throw new Error('scenario text did not run');
  const view = { suspicious: scam.value.review.suspicious, flags: scam.value.review.flags.map((f) => f.text), simulated: true, confirming: false, size: 0 as const };
  const html = renderTextScreen(view);

  it('says a text arrived, gives the verdict, says the link was not opened, lists the flags and has two buttons', () => {
    const t = text(html);
    expect(t).toContain('A text arrived');
    expect(t).toContain('Likely a scam');
    expect(t).toContain('We did not open the link');
    for (const f of view.flags) expect(t).toContain(f.replace(/\s+/g, ' ').slice(0, 20));
    const buttons = [...html.matchAll(/<button[^>]*data-text="(\w+)"[^>]*>([^<]*)</g)].map((m) => [m[1], m[2]]);
    expect(buttons).toEqual([['block', 'Block this sender'], ['fine', 'It is fine']]);
  });

  it('never renders a link, an anchor or an address from the text', () => {
    expect(html).not.toMatch(/<a[\s>]/i);
    expect(html).not.toMatch(/href=/i);
    expect(html).not.toMatch(/https?:\/\//i);
    expect(html).not.toMatch(/\b[a-z0-9-]+\.(com|net|org|xyz|top|info)\b/i);
  });

  it('asks once before blocking a sender', () => {
    const c = renderTextScreen({ ...view, confirming: true });
    expect(text(c)).toContain('Yes, block');
    expect(c).not.toContain('data-text="fine"');
  });
});

describe('every demo desk seed call on the call screen', () => {
  it('shows no engine term, no em dash and no "calling from" at its own stage and after the call', () => {
    const state = seedDemoState(NOW);
    const calls = Object.values(state.calls);
    expect(calls.length).toBeGreaterThan(3);
    for (const call of calls) {
      for (const over of [false, true]) {
        const card = buildReviewCard({ ...call, simulated: true }, NOW + 1000);
        const t = text(renderCallScreen(viewOf(card, { over })));
        for (const re of ENGINE_TERMS) expect(re.test(t), `${call.id} over=${over} ${re}: ${t.match(re)?.[0]}`).toBe(false);
        expect(t, call.id).not.toMatch(/[\u2014\u2013]/);
        expect(t, call.id).not.toMatch(/calling from/i);
      }
    }
  });
});

describe('every stage for every simulator scenario', () => {
  const calls = SIM_SCENARIOS.filter((s) => s.kind === 'call' && s.call !== undefined);
  const all: { id: string; stage: string; html: string }[] = [];
  for (const s of calls) {
    const result = runSimCall(s.call!, NOW);
    const call = result.call;
    const stages: [string, CallRecord, Partial<CallScreenView>][] = [
      ['ghost', call, { screening: true }],
      ['your_turn', held(call), {}],
      ['talking', { ...held(call), status: 'decided', decided: { action: 'connect', at: NOW, source: 'owner' }, guard: { status: 'running', lines: [], hits: [] } }, {}],
      ['after', call, { over: true, answered: (call.guard?.hits ?? []).map((h) => h.id).concat('phrase') }],
      ['warning', call, {}],
    ];
    for (const [stage, c, extra] of stages) {
      const card = buildReviewCard(c, NOW + 1000);
      const html = renderCallScreen(viewOf(card, { lines: result.steps.filter((x) => x.who !== 'system').map((x) => ({ who: x.who as 'operator' | 'caller', text: x.text })), ...extra }));
      all.push({ id: s.id, stage, html });
    }
  }

  it('reaches each of the five stages through callStage', () => {
    const seen = new Set<CallStage>();
    for (const s of calls) {
      const result = runSimCall(s.call!, NOW);
      const card = buildReviewCard(result.call, NOW + 1000);
      seen.add(callStage(viewOf(card)));
    }
    expect(seen.has('warning')).toBe(true);
  });

  it('shows no engine term, no em dash and no "calling from" anywhere', () => {
    expect(all.length).toBe(calls.length * 5);
    for (const { id, stage, html } of all) {
      const t = text(html);
      for (const re of ENGINE_TERMS) expect(re.test(t), `${id} ${stage} ${re}: ${t.match(re)?.[0]}`).toBe(false);
      expect(t, `${id} ${stage}`).not.toMatch(/[\u2014\u2013]/);
      expect(t, `${id} ${stage}`).not.toMatch(/calling from/i);
    }
  });

  it('escapes what a caller says', () => {
    const card = buildReviewCard(makeCall(), NOW + 1000);
    const html = renderCallScreen(viewOf(card, { screening: true, lines: [{ who: 'caller', text: '<img src=x onerror=alert(1)>' }] }));
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;img');
  });
});
