import { describe, expect, it } from 'vitest';
import { pickRounds, renderPractice, scoreWords, type PracticeView } from '../../src/web/practice/render.js';
import type { PracticeItem } from '../../src/server/practice.js';
import { ENGINE_TERMS } from '../../src/web/shared/labels.js';

const call: PracticeItem = {
  id: 'a', kind: 'call', label: 'scam', missed: false,
  shown: { kind: 'call', number: '+14045550155', lines: ['There is a warrant for your arrest <b>x</b>', 'Pay with gift cards'] },
  engine: { flagged: true, verdictWords: 'Likely a scam', flags: ['The caller ID did not check out.', 'The caller asked for gift cards.'] },
  advice: 'Do not pay or give any details. Hang up.',
};
const text: PracticeItem = {
  id: 'b', kind: 'text', label: 'real', missed: false,
  shown: { kind: 'text', text: 'Your appointment is tomorrow at 9:30.' },
  engine: { flagged: false, verdictWords: 'No warning signs found', flags: [] },
  advice: 'This looks fine.',
};
const email: PracticeItem = {
  id: 'c', kind: 'email', label: 'scam', missed: true,
  shown: { kind: 'email', from: 'Prize Desk <claims@x-example.com>', subject: 'You were picked', body: 'Reply with your date of birth.' },
  engine: { flagged: false, verdictWords: 'No warning signs found', flags: [] },
  advice: 'Do not click or reply.',
};

const view = (item: PracticeItem, over: Partial<PracticeView> = {}): PracticeView => ({ phase: 'ask', index: 0, total: 8, item, score: 0, size: 0, ...over });
const text_ = (html: string): string => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const buttons = (html: string): string[] => [...html.matchAll(/<button[^>]*>([^<]*)<\/button>/g)].map((m) => m[1] ?? '');

describe('a practice round', () => {
  it('shows the round, the item and the two answers, and nothing that gives the answer away', () => {
    const html = renderPractice(view(call, { index: 2 }));
    expect(text_(html)).toContain('Round 3 of 8');
    expect(text_(html)).toContain('A call arrived');
    expect(text_(html)).toContain('+14045550155');
    expect(buttons(html)).toEqual(['Real', 'Scam']);
    expect(text_(html)).not.toContain('Likely a scam');
    expect(html).not.toContain('<b>x</b>');
  });

  it('draws a text and an email in their own words', () => {
    expect(text_(renderPractice(view(text)))).toContain('A text arrived');
    const e = text_(renderPractice(view(email)));
    expect(e).toContain('An email arrived');
    expect(e).toContain('You were picked');
    expect(e).toContain('Prize Desk');
  });

  it('never makes a link in the item live', () => {
    const t: PracticeItem = { ...text, shown: { kind: 'text', text: 'Pay at https://bit.ly/3xYz now' } };
    const html = renderPractice(view(t));
    expect(html).not.toMatch(/<a[\s>]/);
    expect(html).not.toContain('href');
  });
});

describe('after an answer', () => {
  it('says right or not right, the real answer, the ghost verdict, the flags and what to do', () => {
    const right = renderPractice(view(call, { phase: 'answered', answer: 'scam' }));
    const t = text_(right);
    expect(t).toContain('You said Scam. That is right.');
    expect(t).toContain('This was a scam.');
    expect(t).toContain('The ghost says: Likely a scam');
    expect(t).toContain('The caller asked for gift cards.');
    expect(t).toContain('What to do: Do not pay or give any details. Hang up.');
    expect(buttons(right)).toEqual(['Next round']);
    const wrong = text_(renderPractice(view(call, { phase: 'answered', answer: 'real' })));
    expect(wrong).toContain('You said Real. That is not right.');
  });

  it('says the ghost missed it too when the item has a miss note, and not otherwise', () => {
    expect(text_(renderPractice(view(email, { phase: 'answered', answer: 'real' })))).toContain('The ghost missed this one too.');
    expect(text_(renderPractice(view(call, { phase: 'answered', answer: 'real' })))).not.toContain('missed this one');
  });

  it('uses See my score on the last round', () => {
    expect(buttons(renderPractice(view(text, { phase: 'answered', answer: 'real', index: 7 })))).toEqual(['See my score']);
  });

  it('shows a shape with the words, never color alone', () => {
    const html = renderPractice(view(call, { phase: 'answered', answer: 'scam' }));
    expect(html).toContain('cs-shape');
  });
});

describe('the end', () => {
  it('shows a plain score, a play again button and a way back, and says nothing was saved', () => {
    const html = renderPractice({ ...view(call), phase: 'done', score: 6 });
    const t = text_(html);
    expect(t).toContain('You spotted 6 of 8');
    expect(t).toContain('Nothing was saved');
    expect(buttons(html)).toEqual(['Play again']);
    expect(html).toContain('href="/"');
  });

  it('words the score plainly', () => {
    expect(scoreWords(6, 8)).toBe('You spotted 6 of 8');
    expect(scoreWords(0, 8)).toBe('You spotted 0 of 8');
    expect(scoreWords(8, 8)).toBe('You spotted 8 of 8');
  });
});

describe('the page rules', () => {
  it('has no timer, no audio, no engine term and no em dash, and escapes values', () => {
    for (const v of [view(call), view(call, { phase: 'answered', answer: 'scam' }), { ...view(call), phase: 'done' as const, score: 3 }]) {
      const html = renderPractice(v);
      expect(html).not.toMatch(/<audio|<video|setTimeout|countdown/i);
      const t = text_(html);
      for (const re of ENGINE_TERMS) expect(t).not.toMatch(re);
      expect(t).not.toContain('\u2014');
    }
  });
});

describe('pickRounds', () => {
  const pool: PracticeItem[] = Array.from({ length: 16 }, (_, i) => ({ ...(i % 2 === 0 ? text : call), id: 'i' + i, label: i % 2 === 0 ? 'real' : 'scam' }) as PracticeItem);
  it('picks 8 distinct items, half real and half scam when the pool allows', () => {
    for (const seed of [0, 0.3, 0.9]) {
      const picked = pickRounds(pool, 8, () => seed);
      expect(picked).toHaveLength(8);
      expect(new Set(picked.map((p) => p.id)).size).toBe(8);
      expect(picked.filter((p) => p.label === 'real')).toHaveLength(4);
    }
  });
  it('takes what there is from a small pool', () => {
    expect(pickRounds(pool.slice(0, 3), 8, Math.random)).toHaveLength(3);
    expect(pickRounds([], 8, Math.random)).toEqual([]);
  });
});
