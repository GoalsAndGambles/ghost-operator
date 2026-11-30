import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  BOT_HIGH_AT,
  BOT_MIDDLE_AT,
  MAX_CHALLENGE_WORDS,
  announcesRelay,
  botSignals,
  canRepeatChallenge,
  checkChallenge,
  pickChallenge,
  runBotCheck,
  scriptFingerprint,
  challengeWordCount,
} from '../../src/engine/bot.js';
import type { BotAnswer, BotInput, Challenge, RelayExemptList } from '../../src/engine/bot.js';
import { decide } from '../../src/engine/rules.js';
import type { BotResult, Signals } from '../../src/engine/types.js';
import { loadRelayExempt, parseRelayExempt } from '../../src/lookup/bot-config.js';

const exempt: RelayExemptList = { source: 'test list', numbers: ['911', '711', '+12065550711'] };

const ans = (texts: Record<string, string>, gaps: number[], extra: Partial<BotAnswer> = {}): BotAnswer[] =>
  Object.entries(texts).map(([slot, text], i) => ({ slot, text, gapSeconds: gaps[i], ...extra }));

const PITCH_ANSWERS = {
  name: 'Hello! Is this the homeowner?',
  target: 'The homeowner',
  reason: 'I am calling about an exclusive offer on your home warranty.',
  source: 'Our records show you qualify.',
};
const STEADY = [1.1, 1.0, 1.1, 1.0];

const input = (o: Partial<BotInput> = {}): BotInput => ({
  callId: 'call-1',
  from: '+13105550201',
  answers: ans(PITCH_ANSWERS, STEADY),
  exempt,
  ...o,
});

describe('bot signals and score (20.1)', () => {
  it('steady gaps plus a stock pitch land in the middle band and ask a challenge', () => {
    const out = runBotCheck(input());
    expect(out.result.score).toBe(50);
    expect(out.result.band).toBe('middle');
    expect(out.result.challenge).toBe('pending');
    expect(out.result.voicemail).toBe(false);
    expect(out.challenge).toBeDefined();
    expect(out.result.reasons.join(' ')).toContain('Answer gaps stayed almost the same');
  });

  it('a failed challenge pushes the score high and sends the call to voicemail, never block', () => {
    const out = runBotCheck(input({ challengeAnswer: { kind: 'voice', text: 'Yes, I can help with that.' } }));
    expect(out.result.challenge).toBe('failed');
    expect(out.result.band).toBe('high');
    expect(out.result.voicemail).toBe(true);
    const d = decide({ from: '+13105550201', stir: 'B', bot: out.result });
    expect(d.action).toBe('voicemail');
    expect(d.reasons.join(' ')).toContain('a score, not a verdict');
  });

  it('a correct answer by keypad or voice passes, with no voicemail', () => {
    const first = runBotCheck(input());
    const c = first.challenge as Challenge;
    const right = c.correctIndex === 0 ? '1' : '2';
    const byKeypad = runBotCheck(input({ challengeAnswer: { kind: 'keypad', digit: right } }));
    expect(byKeypad.result.challenge).toBe('passed');
    expect(byKeypad.result.voicemail).toBe(false);
    const byVoice = runBotCheck(input({ challengeAnswer: { kind: 'voice', text: 'I think it is ' + c.words[c.correctIndex] } }));
    expect(byVoice.result.challenge).toBe('passed');
    expect(decide({ from: '+1', stir: 'B', bot: byVoice.result }).action).toBe('hold_for_owner');
  });

  it('slow, uneven answers never fire the timing signal, even with generic answers', () => {
    const slow = ans(PITCH_ANSWERS, [4, 9, 5, 7]);
    expect(botSignals(input({ answers: slow })).timing.fires).toBe(false);
    const fastVaried = ans(PITCH_ANSWERS, [0.25, 0.4, 0.2, 0.35]);
    expect(botSignals(input({ answers: fastVaried })).timing.fires).toBe(false);
  });

  it('an overlap or an mm-hm is a human cue and cancels the timing signal', () => {
    expect(botSignals(input({ answers: ans(PITCH_ANSWERS, STEADY, { overlapped: true }) })).timing.fires).toBe(false);
    expect(botSignals(input({ answers: ans(PITCH_ANSWERS, STEADY, { backchannel: true }) })).timing.fires).toBe(false);
  });

  it('timing needs at least 2 answers with gaps', () => {
    expect(botSignals(input({ answers: [{ slot: 'name', text: 'Hi', gapSeconds: 1.0 }] })).timing.fires).toBe(false);
  });

  it('a specific, grounded reason is not flagged, and neither is the owner named', () => {
    const grounded = ans({ name: 'Sam', target: 'The owner', reason: 'About the room you posted for rent', source: 'Your post' }, STEADY);
    expect(botSignals(input({ answers: grounded })).ungrounded).toBe(false);
    const named = ans({ name: 'Hi Dana', target: 'The homeowner', reason: 'An important matter' }, STEADY);
    expect(botSignals(input({ answers: named, ownerName: 'Dana' })).ungrounded).toBe(false);
  });

  it('the same script from 3 or more numbers adds 50 and goes straight to voicemail with steady gaps', () => {
    const out = runBotCheck(input({ repeatedScriptInstalls: 3, answers: ans({ name: 'This is the benefits office', reason: 'A message about your coverage' }, [1.0, 1.0]) }));
    expect(out.result.score).toBe(80);
    expect(out.result.voicemail).toBe(true);
    expect(out.challenge).toBeUndefined();
    expect(out.result.reasons.join(' ')).toContain('3 other numbers');
    expect(runBotCheck(input({ repeatedScriptInstalls: 2, answers: ans({ name: 'x' }, []) })).result.score).toBe(0);
  });

  it('scriptFingerprint matches the same words and differs for different words', () => {
    expect(scriptFingerprint(['Hello, there!', 'Our records show you qualify.'])).toBe(scriptFingerprint(['hello there', 'our records show you QUALIFY']));
    expect(scriptFingerprint(['one'])).not.toBe(scriptFingerprint(['two']));
  });

  it('the log keeps the signals and reasons for appeal (20.7)', () => {
    const out = runBotCheck(input({ challengeAnswer: { kind: 'keypad', digit: '9' } }));
    expect(out.log.callId).toBe('call-1');
    expect(out.log.signals?.timing.fires).toBe(true);
    expect(out.log.reasons.length).toBeGreaterThan(0);
    expect(out.result.challenge).toBe('unanswered');
    expect(out.result.voicemail).toBe(false);
  });
});

describe('exemptions (20.5)', () => {
  it('911, 711 and relay numbers are skipped: no score, no challenge', () => {
    for (const from of ['911', '711', '+12065550711', '(206) 555-0711']) {
      const out = runBotCheck(input({ from, repeatedScriptInstalls: 9, talkOver: 'ignored_prompt' }));
      expect(out.result.exempt).toBe(true);
      expect(out.result.score).toBe(0);
      expect(out.result.voicemail).toBe(false);
      expect(out.challenge).toBeUndefined();
    }
  });

  it('a spoken relay announcement exempts the call', () => {
    expect(announcesRelay('Maria from your church. This is a relay call from a deaf caller')).toBe(true);
    expect(announcesRelay('I am the relay operator for a caller')).toBe(true);
    expect(announcesRelay('I am calling about a delay in your order')).toBe(false);
    const out = runBotCheck(input({ answers: ans({ name: 'This is a relay call', reason: 'about an exclusive offer' }, [1.0, 1.0]) }));
    expect(out.result.exempt).toBe(true);
    expect(out.result.exemptReason).toContain('relay');
  });

  it('the committed exempt list loads and rejects bad shapes', () => {
    const l = loadRelayExempt();
    expect(l.ok && l.value.numbers).toContain('911');
    expect(parseRelayExempt({ numbers: ['abc'] }).ok).toBe(false);
    expect(parseRelayExempt({}).ok).toBe(false);
  });

  it('decide() ignores a bot voicemail flag on an exempt result', () => {
    const fake: BotResult = { exempt: true, score: 99, band: 'high', reasons: [], challenge: 'failed', voicemail: true };
    expect(decide({ from: '+1', stir: 'B', bot: fake }).action).toBe('hold_for_owner');
  });
});

describe('the challenge (20.2, 20.6, 20.8)', () => {
  const FORBIDDEN = /\b(bot|robot|human|real person|computer|artificial|verify|captcha|ai)\b/i;

  it('is short, names keypad answers and voicemail, and never says why it is asked', () => {
    const c = pickChallenge('call-1|+13105550201');
    expect(c.text).toMatch(/Press 1 for \w+, 2 for \w+, or 3 for voicemail\./);
    expect(c.text).not.toMatch(FORBIDDEN);
    expect(challengeWordCount(c)).toBeLessThanOrEqual(MAX_CHALLENGE_WORDS);
  });

  it('is tied to the call: the same seed repeats, different seeds vary', () => {
    expect(pickChallenge('a').text).toBe(pickChallenge('a').text);
    const texts = new Set(Array.from({ length: 40 }, (_, i) => pickChallenge('call-' + i).text));
    expect(texts.size).toBeGreaterThan(10);
  });

  it('grades voice answers: word, ordinal, repeat request, voicemail, and a wrong or empty answer', () => {
    const c: Challenge = { category: 'color', words: ['river', 'purple'], correctIndex: 1, text: '' };
    expect(checkChallenge({ kind: 'voice', text: 'Purple.' }, c)).toBe('passed');
    expect(checkChallenge({ kind: 'voice', text: 'the second one' }, c)).toBe('passed');
    expect(checkChallenge({ kind: 'voice', text: 'two' }, c)).toBe('passed');
    expect(checkChallenge({ kind: 'voice', text: 'river' }, c)).toBe('failed');
    expect(checkChallenge({ kind: 'voice', text: 'river or purple' }, c)).toBe('failed');
    expect(checkChallenge({ kind: 'voice', text: 'Sorry, could you say that again?' }, c)).toBe('repeat');
    expect(checkChallenge({ kind: 'voice', text: 'I would like voicemail' }, c)).toBe('voicemail');
    expect(checkChallenge({ kind: 'voice', text: 'Yes, I can help with that.' }, c)).toBe('failed');
    expect(checkChallenge({ kind: 'voice', text: '   ' }, c)).toBe('unanswered');
    expect(checkChallenge({ kind: 'none' }, c)).toBe('unanswered');
  });

  it('repeats once on request, then a second request counts as no answer', () => {
    expect(canRepeatChallenge(0)).toBe(true);
    expect(canRepeatChallenge(1)).toBe(false);
    const ask = input({ challengeAnswer: { kind: 'voice', text: 'Sorry, what?' } });
    const first = runBotCheck(ask);
    expect(first.result.challenge).toBe('pending');
    expect(first.challenge).toBeDefined();
    const second = runBotCheck({ ...ask, repeatsUsed: 1 });
    expect(second.result.challenge).toBe('unanswered');
    expect(second.result.voicemail).toBe(false);
  });

  it('a caller who presses 3 chose voicemail, which is not a bot verdict', () => {
    const out = runBotCheck(input({ challengeAnswer: { kind: 'keypad', digit: '3' } }));
    expect(out.result.challenge).toBe('chose_voicemail');
    expect(out.result.voicemail).toBe(false);
  });
});

const wordsArb = fc.stringMatching(/^[A-Za-z0-9 ,.!?'-]{0,60}$/);
const gapArb = fc.double({ min: 0, max: 12, noNaN: true });
const slotNames = ['name', 'target', 'reason', 'source', 'callback'];
const answersArb = fc.array(
  fc.record({ text: wordsArb, gapSeconds: fc.option(gapArb, { nil: undefined }), overlapped: fc.boolean(), backchannel: fc.boolean() }),
  { minLength: 0, maxLength: 5 },
).map((xs) => xs.map((x, i): BotAnswer => ({ slot: slotNames[i] ?? 'name', ...x })));
const botInputArb: fc.Arbitrary<BotInput> = fc.record({
  callId: fc.string({ maxLength: 12 }),
  from: fc.constantFrom('+13105550201', '+12065550150', '911', '711', '+12065550711', '+14045550123'),
  answers: answersArb,
  repeatedScriptInstalls: fc.option(fc.integer({ min: 0, max: 9 }), { nil: undefined }),
  talkOver: fc.constantFrom('ignored_prompt', 'recovered', 'none', undefined),
  exempt: fc.constant(exempt),
  challengeAnswer: fc.option(
    fc.oneof(
      fc.record({ kind: fc.constant('voice' as const), text: wordsArb }),
      fc.record({ kind: fc.constant('keypad' as const), digit: fc.constantFrom('0', '1', '2', '3', '9', '*') }),
      fc.constant({ kind: 'none' as const }),
    ),
    { nil: undefined },
  ),
  repeatsUsed: fc.integer({ min: 0, max: 2 }),
}) as fc.Arbitrary<BotInput>;

describe('bot check properties (design: Tests)', () => {
  it('the bot score alone never yields block', () => {
    fc.assert(
      fc.property(botInputArb, fc.constantFrom<Signals['stir']>('A', 'B', 'C', 'failed', 'not_available'), (inp, stir) => {
        const bot = runBotCheck(inp).result;
        const base: Signals = { from: inp.from, stir };
        const without = decide(base);
        const withBot = decide({ ...base, bot });
        if (without.action !== 'block') expect(withBot.action).not.toBe('block');
        expect(['hold_for_owner', 'voicemail']).toContain(withBot.action);
      }),
      { numRuns: 500 },
    );
  });

  it('an allow-listed or valid-code caller is never sent to voicemail by the bot check', () => {
    fc.assert(
      fc.property(botInputArb, fc.boolean(), (inp, allow) => {
        const bot = runBotCheck(inp).result;
        const s: Signals = allow
          ? { from: inp.from, stir: 'B', listMatch: 'allow', bot }
          : { from: inp.from, stir: 'B', accessCode: { valid: true, name: 'Family' }, bot };
        expect(decide(s).action).toBe('connect');
      }),
      { numRuns: 300 },
    );
  });

  it('exempt callers (911, relay) never get a score, a challenge or a voicemail flag', () => {
    fc.assert(
      fc.property(
        botInputArb,
        fc.constantFrom('911', '711', '+12065550711', '(206) 555-0711'),
        (inp, from) => {
          const out = runBotCheck({ ...inp, from });
          expect(out.result.exempt).toBe(true);
          expect(out.result.score).toBe(0);
          expect(out.result.voicemail).toBe(false);
          expect(out.result.challenge).toBe('not_needed');
          expect(out.challenge).toBeUndefined();
        },
      ),
      { numRuns: 200 },
    );
  });

  it('a caller who says it is a relay call is never challenged or scored', () => {
    fc.assert(
      fc.property(botInputArb, fc.constantFrom('This is a relay call', 'I am the relay operator', 'relay call from a deaf caller'), (inp, line) => {
        const withLine: BotInput = { ...inp, from: '+14045550123', answers: [...inp.answers, { slot: 'name', text: line }] };
        const out = runBotCheck(withLine);
        expect(out.result.exempt).toBe(true);
        expect(out.challenge).toBeUndefined();
      }),
      { numRuns: 200 },
    );
  });

  it('slow, long-paused or disfluent answers never reach the middle band without a repeated script or steady fast gaps', () => {
    const slowGap = fc.double({ min: 1.7, max: 12, noNaN: true });
    const disfluent = fc.constantFrom(
      'M-m-my name is J-James', 'This is... Doris... from... the church', 'Sorry, I read captions', 'I am Rosa, the cleaner', 'My name is Sam. I am calling about the room',
    );
    fc.assert(
      fc.property(
        fc.array(fc.tuple(disfluent, slowGap), { minLength: 2, maxLength: 5 }),
        fc.constantFrom('ignored_prompt', 'recovered', 'none', undefined),
        (turns, talkOver) => {
          const answers = turns.map(([text, gapSeconds], i): BotAnswer => ({ slot: slotNames[i] ?? 'name', text, gapSeconds }));
          const out = runBotCheck({ callId: 'c', from: '+14045550123', answers, talkOver });
          expect(out.result.score).toBeLessThan(BOT_MIDDLE_AT);
          expect(out.challenge).toBeUndefined();
          expect(out.result.voicemail).toBe(false);
        },
      ),
      { numRuns: 300 },
    );
  });

  it('every challenge accepts a keypad answer: exactly one of 1 and 2 passes, and 3 is voicemail', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 30 }), (seed) => {
        const c = pickChallenge(seed);
        const g1 = checkChallenge({ kind: 'keypad', digit: '1' }, c);
        const g2 = checkChallenge({ kind: 'keypad', digit: '2' }, c);
        expect([g1, g2].filter((g) => g === 'passed')).toHaveLength(1);
        expect([g1, g2].filter((g) => g === 'failed')).toHaveLength(1);
        expect(checkChallenge({ kind: 'keypad', digit: '3' }, c)).toBe('voicemail');
        // The spoken word for the right answer also passes.
        expect(checkChallenge({ kind: 'voice', text: c.words[c.correctIndex] }, c)).toBe('passed');
      }),
      { numRuns: 300 },
    );
  });

  it('every challenge is under 10 seconds, offers voicemail, and never tells the caller they are a bot', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 30 }), (seed) => {
        const c = pickChallenge(seed);
        const words = challengeWordCount(c);
        expect(words).toBeLessThanOrEqual(MAX_CHALLENGE_WORDS);
        // At a slow 2.5 words per second this stays under 10 seconds.
        expect(words / 2.5).toBeLessThan(10);
        expect(c.text).toContain('3 for voicemail');
        expect(c.text).not.toMatch(/\b(bot|robot|human|real person|computer|artificial|verify|captcha)\b/i);
      }),
      { numRuns: 300 },
    );
  });

  it('the score is 0 to 100 and shown as a score, never a certain verdict', () => {
    fc.assert(
      fc.property(botInputArb, (inp) => {
        const out = runBotCheck(inp);
        expect(out.result.score).toBeGreaterThanOrEqual(0);
        expect(out.result.score).toBeLessThanOrEqual(100);
        const text = out.result.reasons.join(' ');
        expect(text).not.toMatch(/definitely|certainly|is a bot|is a robot|you are a bot/i);
        expect(text).not.toMatch(/[\u2014\u2013]/);
        // voicemail only ever follows a high band, and never for an exempt caller.
        if (out.result.voicemail) {
          expect(out.result.band).toBe('high');
          expect(out.result.score).toBeGreaterThanOrEqual(BOT_HIGH_AT);
          expect(out.result.exempt).toBe(false);
        }
      }),
      { numRuns: 400 },
    );
  });
});
