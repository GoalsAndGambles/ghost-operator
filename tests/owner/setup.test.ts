import fc from 'fast-check';
import { afterEach, describe, expect, it } from 'vitest';
import { UNDO_CODE, buildSetupGuide, forwardingCode } from '../../src/owner/setup.js';
import { renderGuide } from '../../src/web/setup/render.js';
import { startServer, type StartedServer } from '../../src/server/index.js';

const usNumber = fc.stringMatching(/^[2-9][0-9]{9}$/);
const allText = (g: ReturnType<typeof buildSetupGuide>): string =>
  g.steps.map((s) => s.title + ' ' + s.body.join(' ') + ' ' + s.codes.map((c) => c.value).join(' ')).join(' ') + g.caveats.join(' ');

describe('setup guide', () => {
  it('gives the AT&T forwarding code and undo code for a configured number', () => {
    const g = buildSetupGuide('+14045550199');
    expect(g.configured).toBe(true);
    const codes = g.steps.flatMap((s) => s.codes.map((c) => c.value));
    expect(codes).toContain('*61*4045550199#');
    expect(codes).toContain('#61#');
    expect(forwardingCode('+14045550199')).toBe('*61*4045550199#');
    expect(UNDO_CODE).toBe('#61#');
  });

  it('has the four steps in a sensible order plus the undo section', () => {
    const g = buildSetupGuide('+14045550199');
    expect(g.steps.map((s) => s.id)).toEqual(['contact', 'silence', 'forward', 'test', 'undo']);
    const contact = g.steps[0];
    expect(contact?.body.join(' ')).toContain('Save (404) 555-0199');
  });

  it('property: the code and the contact come only from the configured number', () => {
    fc.assert(
      fc.property(usNumber, (digits) => {
        const g = buildSetupGuide(digits);
        expect(g.number).toBe('+1' + digits);
        const codes = g.steps.flatMap((s) => s.codes.map((c) => c.value));
        expect(codes).toContain('*61*' + digits + '#');
        expect(codes).toContain('+1' + digits);
      }),
    );
  });

  it('property: a different configured number never leaks the previous one', () => {
    fc.assert(
      fc.property(usNumber, usNumber, (a, b) => {
        fc.pre(a !== b);
        const text = allText(buildSetupGuide(a));
        expect(text).not.toContain(b);
      }),
    );
  });

  it('shows no code and no number when the number is missing or invalid', () => {
    for (const raw of [undefined, '', 'abc', '123']) {
      const g = buildSetupGuide(raw);
      expect(g.configured).toBe(false);
      expect(g.steps.flatMap((s) => s.codes)).toEqual([]);
      expect(allText(g)).not.toContain('*61*');
      expect(allText(g)).toContain('GHOST_OPERATOR_NUMBER');
    }
  });

  it('says codes vary by carrier and that the wizard cannot check the phone', () => {
    const g = buildSetupGuide('+14045550199');
    const text = g.caveats.join(' ');
    expect(text).toContain('Forwarding codes vary by carrier');
    expect(text).toContain('This wizard cannot check your phone');
    const html = renderGuide(g);
    expect(html).toContain('cannot check your phone');
    expect(html).toContain('Silence Unknown Callers');
    expect(html).toContain('test-heard');
  });

  it('keeps the promises: contacts ring normally, no claim of 100%, no em dashes', () => {
    const text = allText(buildSetupGuide('+14045550199'));
    expect(text).toContain('Contacts still ring normally');
    expect(text).toContain('No screen stops 100% of scams');
    expect(text).not.toMatch(/[\u2014\u2013]/);
  });

  it('escapes dynamic values in the rendered page', () => {
    const html = renderGuide({
      configured: true,
      steps: [{ id: 'forward', title: '<b>x</b>', body: ['<script>'], codes: [{ label: '"l"', value: '<v>' }] }],
      caveats: ['<c>'],
    });
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<b>');
    expect(html).toContain('&lt;v&gt;');
  });
});

let running: StartedServer | undefined;
afterEach(async () => {
  if (running) await running.close();
  running = undefined;
});

describe('setup route', () => {
  it('serves the guide for the configured number', async () => {
    running = await startServer(0, { ghostNumber: '+14045550199' });
    const r = await fetch('http://localhost:' + running.port + '/api/setup/guide');
    const j = (await r.json()) as { ok: boolean; guide: { configured: boolean; number: string } };
    expect(j.ok).toBe(true);
    expect(j.guide.configured).toBe(true);
    expect(j.guide.number).toBe('+14045550199');
  });

  it('says the number is not set when there is no configuration', async () => {
    running = await startServer(0, {});
    const r = await fetch('http://localhost:' + running.port + '/api/setup/guide');
    const j = (await r.json()) as { guide: { configured: boolean } };
    expect(j.guide.configured).toBe(false);
  });
});
