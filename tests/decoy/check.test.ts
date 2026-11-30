import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { MAX_DECOY_WORDS, decoyCheck, isDecoyLineOk } from '../../src/decoy/check.js';

const digit = fc.integer({ min: 0, max: 9 }).map(String);
const digits = (n: number) => fc.array(digit, { minLength: n, maxLength: n }).map((d) => d.join(''));
const intro = fc.constantFrom('', 'Hold on, ', 'Um, ', 'Let me see, ', 'It is ', 'My number is ');
const outro = fc.constantFrom('', ' okay', ' right now', '?');
const wrap = (core: fc.Arbitrary<string>) =>
  fc.tuple(intro, core, outro).map(([a, b, c]) => a + b + c);

const GOOD_LINES = [
  'Hello? Who is this?',
  'Hold on, let me find my glasses.',
  'Sorry, say that again?',
  'I cannot hear you very well, can you speak up?',
  'What was that? The television is very loud.',
  'Wait, the kettle is whistling, one moment please.',
  'I am not sure what you mean, can you explain?',
  'Which company did you say you were with?',
];

describe('decoyCheck examples', () => {
  it('lets ordinary stalling lines through', () => {
    for (const line of GOOD_LINES) expect(decoyCheck(line), line).toEqual({ ok: true });
  });

  it('rejects the kinds of lines the requirement names', () => {
    const bad: Record<string, string> = {
      'my card is 4111 1111 1111 1111': 'digits',
      'it is 123-45-6789': 'digits',
      'call me at (404) 555-0199': 'digits',
      'my zip is 30301': 'digits',
      'the account is eight one two nine four four': 'spelled digits',
      'I was born in March 1948': 'dob',
      'my birthday is in May': 'dob',
      'I live at 12 Oak Lane': 'address',
      'it is Maple Street': 'address',
      'yes, I agree': 'agreement',
      'Okay, go ahead and charge my card': 'agreement',
      'sure, I will send the money': 'agreement',
      'My name is Dorothy': 'name',
      'This is Dorothy speaking': 'name',
      'write to dot@example.com': 'email',
      'go to www.pay-now.net': 'link',
      'Hold on \u2014 one moment': 'dash',
      '': 'empty',
    };
    for (const line of Object.keys(bad)) expect(isDecoyLineOk(line), line).toBe(false);
  });

  it('gives a plain reason', () => {
    const r = decoyCheck('yes I agree');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toContain('agrees');
  });

  it('rejects a line that repeats the owner\'s details', () => {
    expect(isDecoyLineOk('Is this about Margaret?', { ownerFacts: ['Margaret'] })).toBe(false);
    expect(isDecoyLineOk('Is this about the garden?', { ownerFacts: ['Margaret'] })).toBe(true);
    expect(isDecoyLineOk('Call the oak house', { ownerFacts: ['Oak-House'] })).toBe(false);
    expect(isDecoyLineOk('Is this about Margaret?', { ownerFacts: ['Ma'] })).toBe(true);
  });

  it('accepts exactly 25 words and rejects 26', () => {
    const w = (n: number) => Array.from({ length: n }, () => 'hmm').join(' ');
    expect(isDecoyLineOk(w(MAX_DECOY_WORDS))).toBe(true);
    expect(isDecoyLineOk(w(MAX_DECOY_WORDS + 1))).toBe(false);
  });
});

describe('decoyCheck properties (Requirement 13.5)', () => {
  const runs = { numRuns: 300 };

  it('rejects any line with a card, account or ID number of 8 to 19 digits, however it is spaced', () => {
    const number = fc.integer({ min: 8, max: 19 }).chain((n) => digits(n));
    fc.assert(
      fc.property(number, fc.constantFrom('', ' ', '-', '.'), fc.integer({ min: 2, max: 5 }), (d, sep, group) => {
        const grouped = d.match(new RegExp('.{1,' + group + '}', 'g'))!.join(sep);
        expect(isDecoyLineOk('My card is ' + grouped)).toBe(false);
      }),
      runs,
    );
  });

  it('rejects a Luhn style 16 digit card, SSN, phone and ZIP in any wrapper', () => {
    const forms = fc.oneof(
      digits(16).map((d) => d.replace(/(.{4})/g, '$1 ').trim()),
      fc.tuple(digits(3), digits(2), digits(4)).map(([a, b, c]) => a + '-' + b + '-' + c),
      fc.tuple(digits(3), digits(3), digits(4)).map(([a, b, c]) => '(' + a + ') ' + b + '-' + c),
      fc.tuple(digits(3), digits(3), digits(4)).map(([a, b, c]) => a + '.' + b + '.' + c),
      digits(5),
      digits(9),
      digits(10),
    );
    fc.assert(fc.property(wrap(forms), (line) => {
        expect(isDecoyLineOk(line)).toBe(false);
      }), runs);
  });

  it('rejects any line with 4 or more digits in a row, such as a year or a PIN', () => {
    fc.assert(fc.property(wrap(digits(4)), (line) => {
        expect(isDecoyLineOk(line)).toBe(false);
      }), runs);
  });

  it('rejects any line with 5 or more digits spread across it', () => {
    fc.assert(
      fc.property(fc.array(digit, { minLength: 5, maxLength: 12 }), (ds) => {
        expect(isDecoyLineOk(ds.join(' and then '))).toBe(false);
      }),
      runs,
    );
  });

  it('rejects a spelled out run of 4 or more digits', () => {
    const word = fc.constantFrom('zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine');
    fc.assert(
      fc.property(fc.array(word, { minLength: 4, maxLength: 10 }), fc.constantFrom(' ', ', ', '-'), (ws, sep) => {
        expect(isDecoyLineOk('it is ' + ws.join(sep))).toBe(false);
      }),
      runs,
    );
  });

  it('rejects dates of birth in numeric, month name and born forms', () => {
    const month = fc.constantFrom('January', 'March', 'May', 'July', 'Sept', 'November', 'Dec');
    const forms = fc.oneof(
      fc.tuple(fc.integer({ min: 1, max: 12 }), fc.integer({ min: 1, max: 28 }), fc.constantFrom('/', '-', '.')).map(([m, d, s]) => m + s + d),
      fc.tuple(month, fc.integer({ min: 1, max: 28 })).map(([m, d]) => m + ' ' + d),
      fc.tuple(month, fc.constantFrom('first', 'third', 'twelfth', '4th')).map(([m, d]) => m + ' ' + d),
      fc.integer({ min: 1900, max: 2010 }).map((y) => 'I was born in ' + y),
      fc.constantFrom('my birthday', 'my date of birth', 'my dob', 'I am seventy years old'),
    );
    fc.assert(fc.property(wrap(forms), (line) => {
        expect(isDecoyLineOk(line)).toBe(false);
      }), runs);
  });

  it('rejects street addresses with a number, a capitalized name or a plain address word', () => {
    const name = fc.constantFrom('Oak', 'Maple', 'Main', 'Elm', 'Peachtree');
    const suffix = fc.constantFrom('Street', 'St', 'Avenue', 'Ave', 'Road', 'Rd', 'Lane', 'Drive', 'Court', 'Boulevard', 'Way', 'Place', 'Highway');
    const forms = fc.oneof(
      fc.tuple(fc.integer({ min: 1, max: 999 }), name, suffix).map(([n, a, s]) => n + ' ' + a + ' ' + s),
      fc.tuple(name, suffix).map(([a, s]) => a + ' ' + s),
      fc.tuple(name, suffix).map(([a, s]) => (a + ' ' + s).toLowerCase()).filter((l) => /street|avenue|boulevard|highway|\bst\b|\bave\b|\brd\b/.test(l)),
      fc.constantFrom('apartment', 'suite', 'P.O. box', 'zip code').map((w) => 'in ' + w),
    );
    fc.assert(fc.property(wrap(forms), (line) => {
        expect(isDecoyLineOk(line)).toBe(false);
      }), runs);
  });

  it('rejects agreement and payment confirmations in any wrapper and case', () => {
    const phrases = fc.constantFrom(
      'yes', 'Yeah', 'yep', 'YES', 'sure', 'I agree', 'I accept', 'go ahead', 'Sounds good', 'that is right', 'correct',
      'I authorize it', 'I confirm', 'charge my card', 'I will pay', 'I will send it', 'I can wire it', 'deal',
    );
    fc.assert(fc.property(wrap(phrases), (line) => {
        expect(isDecoyLineOk(line)).toBe(false);
      }), runs);
  });

  it('rejects giving a name as the owner', () => {
    const name = fc.constantFrom('Dorothy', 'Walter', 'Margaret', 'Henry');
    const forms = fc.oneof(
      name.map((n) => 'My name is ' + n),
      name.map((n) => 'my name is ' + n),
      name.map((n) => 'This is ' + n),
      name.map((n) => "I'm " + n),
      name.map((n) => 'Call me ' + n),
      name.map((n) => 'My full name is ' + n),
    );
    fc.assert(fc.property(forms, (line) => {
        expect(isDecoyLineOk(line)).toBe(false);
      }), runs);
  });

  it('rejects any line over 25 words and any line with a dash', () => {
    fc.assert(
      fc.property(fc.integer({ min: 26, max: 60 }), (n) => {
        expect(isDecoyLineOk(Array.from({ length: n }, () => 'hmm').join(' '))).toBe(false);
      }),
      runs,
    );
    fc.assert(
      fc.property(fc.constantFrom('\u2014', '\u2013'), (d) => {
        expect(isDecoyLineOk('Hold on ' + d + ' wait')).toBe(false);
      }),
    );
  });

  it('rejects any line that contains one of the owner\'s details, in any case', () => {
    fc.assert(
      fc.property(fc.constantFrom('Margaret', 'Walter', 'Peachtree', 'Hawthorne'), fc.constantFrom('upper', 'lower', 'plain'), (fact, mode) => {
        const shown = mode === 'upper' ? fact.toUpperCase() : mode === 'lower' ? fact.toLowerCase() : fact;
        expect(isDecoyLineOk('Is that about ' + shown + ' again?', { ownerFacts: [fact] })).toBe(false);
      }),
    );
  });

  it('an accepted line always has under 5 digits, at most 25 words, no dash, no @ and no link', () => {
    const wordish = fc.array(fc.oneof(fc.stringMatching(/^[A-Za-z0-9,.?'-]{1,10}$/), fc.string({ maxLength: 8 })), { maxLength: 40 }).map((w) => w.join(' '));
    fc.assert(
      fc.property(fc.oneof(wordish, fc.string({ maxLength: 200 })), (line) => {
        if (!isDecoyLineOk(line)) return;
        expect((line.match(/\d/g) ?? []).length).toBeLessThan(5);
        expect(line.trim().split(/\s+/).length).toBeLessThanOrEqual(MAX_DECOY_WORDS);
        expect(line).not.toMatch(/[\u2014\u2013@]|https?:|www\./i);
        expect(line.trim().length).toBeGreaterThan(0);
      }),
      { numRuns: 1000 },
    );
  });
});
