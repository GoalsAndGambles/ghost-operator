// The family phrase setting on the owner page and the demo desk (Requirement 27.12). Pure HTML, real functions.
import { describe, expect, it } from 'vitest';
import { renderFamilyPhrase } from '../../src/web/owner/render-phrase.js';
import { renderSettings } from '../../src/web/owner/render-dashboard.js';

const text = (h: string) => h.replace(/<[^>]*>/g, ' ').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ');
const SET_AT = Date.parse('2026-12-01T12:00:00Z');

describe('not set', () => {
  const h = renderFamilyPhrase({ set: false }, {});
  it('shows one form with a question and an answer, and says it is off', () => {
    expect(h).toContain('aria-label="Family phrase"');
    expect((h.match(/<form id="phrase-form"/g) ?? []).length).toBe(1);
    expect(h).toContain('id="phrase-question"');
    expect(h).toContain('id="phrase-answer"');
    expect(text(h)).toContain('Off. Nobody is asked a family question.');
    expect(h).not.toContain('data-phrase-remove');
  });
  it('explains when it is asked, in plain words, and warns about speech recognition', () => {
    const t = text(h);
    expect(t).toContain('only when a caller gives a valid access code and also asks for money');
    expect(t).toContain('never blocks');
    expect(t).toContain('one to three plain words');
    expect(t).toContain('speech recognition');
  });
  it('labels every field', () => {
    for (const id of ['phrase-question', 'phrase-answer']) expect(h).toContain('for="' + id + '"');
  });
});

describe('set', () => {
  const h = renderFamilyPhrase({ set: true, question: 'What was the name of our first dog?', setAt: SET_AT }, {});
  it('shows the question and the date, a change form and a remove button, and never an answer', () => {
    expect(text(h)).toContain('What was the name of our first dog?');
    expect(text(h)).toContain('2026-12-01');
    expect(h).toContain('data-phrase-remove');
    expect(text(h)).toContain('Change family phrase');
    expect(text(h)).toContain('The answer is not shown again');
  });
  it('escapes the question', () => {
    const x = renderFamilyPhrase({ set: true, question: '<img src=x onerror=1> dog?', setAt: SET_AT }, {});
    expect(x).not.toContain('<img');
    expect(x).toContain('&lt;img');
  });
});

describe('shown once', () => {
  it('shows the normalized answer in one status line only when given', () => {
    const once = renderFamilyPhrase({ set: true, question: 'What was the name of our first dog?', setAt: SET_AT }, { shownOnce: 'biscuit' });
    expect(once).toContain('role="status"');
    expect(text(once)).toContain('"biscuit"');
    expect((once.match(/biscuit/g) ?? []).length).toBe(1);
    const again = renderFamilyPhrase({ set: true, question: 'What was the name of our first dog?', setAt: SET_AT }, {});
    expect(again).not.toContain('biscuit');
  });
});

describe('demo desk', () => {
  it('says plainly that it is a sandbox', () => {
    expect(text(renderFamilyPhrase({ set: false }, { demo: true }))).toContain('Demo: this stays in your demo tab. Nothing is stored on a server and no real caller is ever asked.');
    expect(text(renderFamilyPhrase({ set: false }, {}))).not.toContain('Demo:');
  });
});

describe('in the safety settings', () => {
  it('is one section under the guard and the trusted contact', () => {
    const base = { log: [], allow: [], block: [], callbacks: [], codes: [], texts: [], sms: { repliesPending: true } };
    const h = renderSettings({ ...base, familyPhrase: { set: false } }, {});
    expect((h.match(/aria-label="Family phrase"/g) ?? []).length).toBe(1);
    expect(h.indexOf('Trusted contact')).toBeLessThan(h.indexOf('Family phrase'));
    expect(renderSettings(base, {})).toContain('aria-label="Family phrase"');
  });
});
