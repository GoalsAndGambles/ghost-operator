import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { parseSender, reviewEmail, ATTACHMENT_RE } from '../../src/engine/email.js';

const ids = (r: { flags: readonly { id: string }[] }): string[] => r.flags.map((f) => f.id.split(':')[0] ?? '');

describe('parseSender', () => {
  it('reads a display name and an address, quoted or not, and a bare address', () => {
    expect(parseSender('Amazon Support <support@amazon-billing-help.com>')).toEqual({ name: 'Amazon Support', address: 'support@amazon-billing-help.com', domain: 'amazon-billing-help.com' });
    expect(parseSender('"PayPal" <a@b.example.com>')).toMatchObject({ name: 'PayPal', domain: 'b.example.com' });
    expect(parseSender('Bob@Mail.Example.COM')).toEqual({ name: '', address: 'bob@mail.example.com', domain: 'mail.example.com' });
    expect(parseSender('just a name')).toEqual({ name: 'just a name', address: '', domain: '' });
    expect(parseSender('')).toEqual({ name: '', address: '', domain: '' });
  });
});

describe('reviewEmail flags', () => {
  it('flags a display name that names a brand while the address domain is not the brand', () => {
    const r = reviewEmail({ from: 'PayPal Billing <billing@mail-service.top>', subject: 'Hello', body: 'Hi' });
    expect(ids(r)).toContain('display-brand');
    expect(r.flags.find((f) => f.id.startsWith('display-brand'))?.text).toMatch(/paypal/i);
  });

  it('does not flag the real brand, or a word that only contains a brand name', () => {
    expect(ids(reviewEmail({ from: 'PayPal <service@paypal.com>', subject: 'x', body: 'y' }))).not.toContain('display-brand');
    expect(ids(reviewEmail({ from: 'Purchase Desk <a@shop-example.com>', subject: 'x', body: 'y' }))).not.toContain('display-brand');
    expect(ids(reviewEmail({ from: 'Groups Team <a@shop-example.com>', subject: 'x', body: 'y' }))).not.toContain('display-brand');
    expect(ids(reviewEmail({ from: 'Apple <no_reply@email.apple.com>', subject: 'x', body: 'y' }))).not.toContain('display-brand');
  });

  it('flags a sender domain that copies a brand', () => {
    const r = reviewEmail({ from: 'Support <help@paypal-billing-center.com>', subject: 'x', body: 'y' });
    expect(ids(r)).toContain('sender-lookalike');
  });

  it('flags a reply-to that differs from the sender, only when headers were pasted', () => {
    const withHeaders = reviewEmail({
      from: 'Title Co <closing@title-example.com>', subject: 'x', body: 'y',
      headers: 'From: Title Co <closing@title-example.com>\nReply-To: desk@elsewhere-example.top\nSubject: x',
    });
    expect(ids(withHeaders)).toContain('reply-to');
    const same = reviewEmail({ from: 'a@title-example.com', subject: 'x', body: 'y', headers: 'From: a@title-example.com\nReply-To: b@title-example.com' });
    expect(ids(same)).not.toContain('reply-to');
    const none = reviewEmail({ from: 'Title Co <closing@title-example.com>', subject: 'x', body: 'Reply-To: desk@elsewhere-example.top' });
    expect(ids(none)).not.toContain('reply-to');
  });

  it('takes the sender from pasted headers when the sender line is empty', () => {
    const r = reviewEmail({ from: '', subject: 'x', body: 'y', headers: 'From: PayPal <x@mail-service.top>' });
    expect(ids(r)).toContain('display-brand');
  });

  it('flags verify your account, gift card and wire asks, and risky attachments', () => {
    expect(ids(reviewEmail({ from: 'a@x-example.com', subject: 'Notice', body: 'Please verify your account today.' }))).toContain('credentials');
    expect(ids(reviewEmail({ from: 'a@x-example.com', subject: 'Favor', body: 'Buy gift cards and send me the codes.' }))).toContain('gift-wire');
    expect(ids(reviewEmail({ from: 'a@x-example.com', subject: 'Deposit', body: 'Please wire the deposit to the new account.' }))).toContain('gift-wire');
    for (const body of ['See invoice.zip attached.', 'Open the attached payment_details.html attachment.', 'Run setup.exe to continue', 'The file Statement.docm is attached']) {
      expect(ids(reviewEmail({ from: 'a@x-example.com', subject: 'Docs', body })), body).toContain('attachment');
    }
  });

  it('does not read a risky file name as a web link', () => {
    const r = reviewEmail({ from: 'a@x-example.com', subject: 'Docs', body: 'See setup.exe and invoice.zip attached.' });
    expect(r.domains).toEqual([]);
  });

  it('reuses the text review for links and pressure', () => {
    const r = reviewEmail({ from: 'a@x-example.com', subject: 'Package', body: 'Pay the fee at https://bit.ly/3xYz within 24 hours or it is returned.' });
    expect(r.domains).toContain('bit.ly');
    expect(ids(r)).toEqual(expect.arrayContaining(['shortener', 'urgency']));
    expect(r.suspicious).toBe(true);
  });

  it('finds nothing in an ordinary email and says so without calling it safe', () => {
    const r = reviewEmail({ from: 'Carol <carol@mailbox-example.com>', subject: 'Block party', body: 'We are having a block party on the 15th at noon. Bring a dish.' });
    expect(r.flags).toEqual([]);
    expect(r.suspicious).toBe(false);
  });

  it('keeps the sender and the reply-to in the result', () => {
    const r = reviewEmail({ from: 'A <a@x-example.com>', subject: 's', body: 'b', headers: 'Reply-To: z@y-example.com' });
    expect(r.sender.domain).toBe('x-example.com');
    expect(r.replyTo).toBe('z@y-example.com');
  });

  it('property: never throws and always returns arrays, whatever is pasted', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 300 }), fc.string({ maxLength: 120 }), fc.string({ maxLength: 800 }), fc.string({ maxLength: 200 }), (from, subject, body, headers) => {
        const r = reviewEmail({ from, subject, body, headers });
        expect(Array.isArray(r.flags)).toBe(true);
        expect(r.suspicious).toBe(r.flags.length > 0);
        for (const f of r.flags) expect(f.text).not.toContain('\u2014');
      }),
      { numRuns: 100 },
    );
  });

  it('exports the attachment pattern used by the flag', () => {
    expect(ATTACHMENT_RE.test('invoice.zip')).toBe(true);
    expect(ATTACHMENT_RE.test('photos.jpg')).toBe(false);
  });
});
