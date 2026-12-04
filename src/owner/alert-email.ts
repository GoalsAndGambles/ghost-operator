// The owner alert email (Requirement 39.1 to 39.6, 39.13): an html part and a text part from one content model, worded as
// docs/ALERT-COPY.md says, word for word. Pure: an Alert and a layout in, strings out.
//
// Html rules: inline styles only (no style block, no script, no SVG, no remote font), one column at most 600 px wide, text that
// reads with images off, and colors with at least 4.5 to 1 contrast (EMAIL_COLOR_PAIRS and TAG_COLOR_PAIRS, checked by a test).
// Every value placed in the html goes through escapeHtml. A row whose value is not set is left out, never shown empty.

import type { Alert } from './alerts.js';
import { formatUsNumber, riskWord, verdictWordsFor, type AlertFacts } from './alert-facts.js';

export interface EmailLayout {
  // The public address of this server, without a trailing slash. The logo is <baseUrl>/icons/ghost-mascot-96.png. Empty means no image.
  readonly baseUrl: string;
  readonly supportEmail?: string;
  readonly supportPhone?: string;
}

export interface RenderedEmail {
  readonly subject: string;
  readonly preheader: string;
  readonly html: string;
  readonly text: string;
}

export const LOGO_PATH = '/icons/ghost-mascot-96.png';

type Tone = 'green' | 'amber' | 'red';

const TAG_COLORS: Readonly<Record<Tone, { readonly fg: string; readonly bg: string }>> = {
  green: { fg: '#14532d', bg: '#dcfce7' },
  amber: { fg: '#78350f', bg: '#fef3c7' },
  red: { fg: '#7f1d1d', bg: '#fee2e2' },
};

const C = {
  page: '#f3f4f6',
  card: '#ffffff',
  headBg: '#12312b',
  headText: '#ffffff',
  text: '#1f2933',
  muted: '#4b5563',
  button: '#1d4ed8',
  buttonText: '#ffffff',
  link: '#1d4ed8',
} as const;

// Text color, background, and where it is used. Each pair is at least 4.5 to 1 and each text color appears in every email.
export const EMAIL_COLOR_PAIRS: readonly (readonly [string, string, string])[] = [
  [C.text, C.card, 'body text on the card'],
  [C.muted, C.card, 'grey labels on the card'],
  [C.headText, C.headBg, 'header name on the header bar'],
  [C.buttonText, C.button, 'button text on the button'],
  [C.muted, C.page, 'footer text on the page'],
  [C.link, C.card, 'link color on the card'],
];

export const TAG_COLOR_PAIRS: readonly (readonly [string, string, string])[] = (Object.keys(TAG_COLORS) as Tone[]).map(
  (t) => [TAG_COLORS[t].fg, TAG_COLORS[t].bg, 'tag ' + t] as const,
);

function channel(hex: string, at: number): number {
  const v = parseInt(hex.slice(at, at + 2), 16) / 255;
  return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}

function luminance(hex: string): number {
  return 0.2126 * channel(hex, 1) + 0.7152 * channel(hex, 3) + 0.0722 * channel(hex, 5);
}

// WCAG contrast ratio of two #rrggbb colors.
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

export function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

// --- The content, in the words of docs/ALERT-COPY.md ---

interface Model {
  readonly subject: string;
  readonly preheader: string;
  readonly status: string;
  readonly tag?: { readonly words: string; readonly tone: Tone };
  readonly rows: readonly (readonly [string, string])[];
  // The city and state the phone company lists, when either is known: card 3, "Where the number is listed".
  readonly place?: { readonly city?: string; readonly state?: string };
  // Lines with a check mark (a held caller's three choices), then plain advice lines.
  readonly checks: readonly string[];
  readonly advice: readonly string[];
  readonly buttonLabel: string;
  // The line above the link in the text part.
  readonly textLinkLead: string;
  // Lines under the button (the 45 second and 15 minute lines).
  readonly notes: readonly string[];
}

const STAMP_TITLE = 'How to know this is really us';
const STAMP_TEXT =
  'Ghost Operator never asks for a password, a code, money or gift cards. If you are not sure, skip the link and open your owner desk from your own bookmark or app.';
const FOOTER_WHY = 'You got this email because email alerts are on for your Ghost Operator line.';
const FOOTER_STOP = 'To stop email alerts, open your owner desk and turn off Email alerts in Safety settings.';
const FOOTER_NAME = 'Ghost Operator by Goals and Gambles LLC';
const HAPPENED_TITLE = 'What happened';
const FOUND_TITLE = 'What we found';
const PLACE_TITLE = 'Where the number is listed';
const DO_TITLE = 'What you can do';
const MAP_BUTTON = 'See it on a map';
const MAP_URL = 'https://www.google.com/maps/search/?api=1&query=';

function placeOfFacts(f: AlertFacts | undefined): Model['place'] {
  if (f === undefined) return undefined;
  const city = f.city ?? '';
  const state = f.state ?? '';
  if (city === '' && state === '') return undefined;
  return { ...(city === '' ? {} : { city }), ...(state === '' ? {} : { state }) };
}

// The map search link holds the city and state only, never the phone number or the name. Each part is URL-encoded.
function mapUrl(place: NonNullable<Model['place']>): string {
  return MAP_URL + [place.city, place.state].filter((p): p is string => p !== undefined).map(encodeURIComponent).join(',');
}

function placeSentence(place: NonNullable<Model['place']>): string {
  const where = [place.city, place.state].filter((p): p is string => p !== undefined).join(', ');
  return 'The phone company lists this number in ' + where + '. The caller may be somewhere else.';
}

function tagFor(risk: AlertFacts['risk']): Model['tag'] {
  if (risk === undefined) return undefined;
  return { words: verdictWordsFor(risk), tone: risk === 'high' ? 'red' : risk === 'medium' ? 'amber' : 'green' };
}

function placeOf(f: AlertFacts): string {
  const city = f.city ?? '';
  const state = f.state ?? '';
  if (city !== '' && state !== '') return city + ', ' + state;
  return city !== '' ? city : state !== '' ? state : 'Not listed';
}

// The rows shared by the kinds, in the order of card 2: number, what they said (kinds that have it), place, name. With no facts
// at all there is nothing to say, so no rows.
function whoRows(f: AlertFacts | undefined, said: boolean): [string, string][] {
  if (f === undefined) return [];
  const rows: [string, string][] = [];
  if (f.number !== undefined && f.number !== '') rows.push(['Phone number', formatUsNumber(f.number)]);
  if (said) rows.push(['What they said', f.reason === undefined ? 'They did not say' : '"' + f.reason + '"']);
  rows.push(['Place the phone company lists for this number', placeOf(f)]);
  rows.push(['Name the phone company shows', f.name === undefined ? 'Not listed' : f.name + ' (this can be wrong)']);
  return rows;
}

// The reference lines of a held caller or scam card (Requirement 41.12), under the button. The "Or text" line needs the Ghost
// Operator number. An alert with no reference has neither.
function refNotes(alert: Alert): string[] {
  if (alert.ref === undefined || alert.ref === '') return [];
  const to = alert.textTo === undefined || alert.textTo === '' ? undefined : formatUsNumber(alert.textTo);
  return ['Reference: ' + alert.ref, ...(to === undefined ? [] : ['Or text BLOCK ' + alert.ref + ' to ' + to])];
}

function placeField(f: AlertFacts | undefined): Pick<Model, 'place'> | Record<string, never> {
  const place = placeOfFacts(f);
  return place === undefined ? {} : { place };
}

function holdModel(alert: Alert): Model {
  const f = alert.facts;
  const rows = whoRows(f, true);
  if (f !== undefined) {
    if (f.callerId !== undefined) rows.push(['Caller ID check', f.callerId === 'passed' ? 'Passed' : f.callerId === 'failed' ? 'Did not pass' : 'Not checked']);
    if (f.ftcCount !== undefined) {
      rows.push(['FTC complaints about this number', f.ftcCount === 0 ? 'None found' : String(f.ftcCount) + ' (people filed these; the FTC has not confirmed them)']);
    }
    if (f.accessCode !== undefined) rows.push(['Access code', f.accessCode === 'given' ? 'Gave a code' : 'No code']);
    if (f.risk !== undefined) rows.push(['Our screener thinks', verdictWordsFor(f.risk) + '. Risk: ' + riskWord(f.risk) + '.']);
  }
  const number = f?.number === undefined || f.number === '' ? undefined : formatUsNumber(f.number);
  const tag = tagFor(f?.risk);
  return {
    subject: 'A caller is on hold for you' + (number === undefined ? '' : ': ' + number),
    preheader: 'Let them ring through, send them to voicemail, or block them. Voicemail in 45 seconds if you do nothing.',
    status: 'Someone called you. We answered and put them on hold.',
    ...(tag === undefined ? {} : { tag }),
    rows,
    ...placeField(f),
    checks: ['Let it ring through', 'Send to voicemail', 'Block this number'],
    advice: [],
    buttonLabel: 'Choose now',
    textLinkLead: 'Choose now:',
    notes: ['If you do nothing, the caller goes to voicemail in 45 seconds.', 'This link works for 15 minutes.', ...refNotes(alert)],
  };
}

function guardModel(alert: Alert): Model {
  const f = alert.facts;
  const rows = whoRows(f, false);
  if (f?.tactic !== undefined && f.tactic !== '') rows.push(['What the guard heard', f.tactic]);
  const number = f?.number === undefined || f.number === '' ? undefined : formatUsNumber(f.number);
  return {
    subject: 'Scam warning on your call' + (number === undefined ? '' : ' with ' + number),
    preheader: 'Our call guard heard something scammers often say. It will not hang up for you.',
    status: 'Our call guard heard a scam trick on a call you took.',
    tag: { words: 'Scam warning', tone: 'red' },
    rows,
    ...placeField(f),
    checks: [],
    advice: [
      'The guard never hangs up for you.',
      'If something feels wrong, hang up.',
      'Never send money, gift cards or codes to a caller.',
      'Call family on a number you already know.',
    ],
    buttonLabel: 'See this call',
    textLinkLead: 'See this call:',
    notes: refNotes(alert),
  };
}

function phraseModel(alert: Alert): Model {
  const f = alert.facts;
  const rows = whoRows(f, true);
  const failed = alert.phraseWhy !== 'error';
  const advice: string[] = [];
  if (failed) advice.push('Someone may know your access code. You may want to change it in your owner desk.');
  if (alert.codeMayHaveLeaked === true) {
    advice.push('This code has now had 5 failed family phrase tries today, so it may have leaked. Open the review card and tap Revoke this code.');
  }
  return {
    subject: failed ? 'A caller had your code but not the family phrase' : 'A caller had your code, but we could not check the family phrase',
    preheader: failed ? 'Someone may know your access code. Please check.' : 'The family phrase check did not run on this call. Please look.',
    status: failed ? 'A caller gave a correct access code but missed the family phrase.' : 'A caller gave a correct access code, but the family phrase check did not run.',
    tag: { words: 'Please check', tone: 'amber' },
    rows,
    ...placeField(f),
    checks: [],
    advice,
    buttonLabel: 'See this call',
    textLinkLead: 'See this call:',
    notes: [],
  };
}

function codesModel(alert: Alert): Model {
  const length = alert.pauseLength;
  return {
    subject: 'Code entry is paused on your line',
    preheader: 'Too many wrong codes were tried. Entry is paused' + (length === undefined ? '.' : ' for ' + length + '.'),
    status: 'Too many wrong access codes were tried, so we paused code entry.',
    tag: { words: 'Paused', tone: 'amber' },
    rows: length === undefined ? [] : [['Paused for', length]],
    checks: [],
    advice: ['This can mean someone is guessing your code. If you did not expect this, change your code in your owner desk.'],
    buttonLabel: 'Open my owner desk',
    textLinkLead: 'Open my owner desk:',
    notes: [],
  };
}
function summaryModel(alert: Alert): Model {
  return {
    subject: 'More calls were screened',
    preheader: alert.body,
    status: alert.body,
    tag: { words: 'Summary', tone: 'green' },
    rows: [],
    checks: [],
    advice: ['Alerts are limited so a burst of calls cannot fill your inbox. The calls are all on your owner desk.'],
    buttonLabel: 'Open my owner desk',
    textLinkLead: 'Open my owner desk:',
    notes: [],
  };
}

function modelFor(alert: Alert): Model {
  return alert.kind === 'guard' ? guardModel(alert) : alert.kind === 'phrase' ? phraseModel(alert) : alert.kind === 'codes' ? codesModel(alert) : alert.kind === 'summary' ? summaryModel(alert) : holdModel(alert);
}

// "Questions? Email {EMAIL} or call {PHONE}." / "Questions? Email {EMAIL}." / nothing. A phone with no email is left out.
// One plain address: no space, quote, angle bracket, ? or &, no newline, exactly one @. A bad value leaves the line out.
const PLAIN_EMAIL = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/;
// Digits, spaces, dashes, dots, parentheses and one leading +, with at least 3 digits.
const PLAIN_PHONE = /^\+?[0-9 ().-]+$/;

export function plainEmail(value: string | undefined): string | undefined {
  return value !== undefined && PLAIN_EMAIL.test(value) ? value : undefined;
}

export function plainPhone(value: string | undefined): string | undefined {
  return value !== undefined && PLAIN_PHONE.test(value) && value.replace(/\D/g, '').length >= 3 ? value : undefined;
}

// The tel: number: digits and a leading + only.
function telDigits(phone: string): string {
  return (phone.startsWith('+') ? '+' : '') + phone.replace(/\D/g, '');
}

interface SupportParts {
  readonly email: string;
  readonly phone?: string;
}

function supportParts(layout: EmailLayout): SupportParts | undefined {
  const email = plainEmail(layout.supportEmail);
  if (email === undefined) return undefined;
  const phone = plainPhone(layout.supportPhone);
  return phone === undefined ? { email } : { email, phone };
}

function supportLine(layout: EmailLayout): string | undefined {
  const s = supportParts(layout);
  if (s === undefined) return undefined;
  return 'Questions? Email ' + s.email + (s.phone === undefined ? '.' : ' or call ' + s.phone + '.');
}

// The same line for the html part: the address is a mailto: link and the phone is a tel: link. Both are escaped.
function supportHtml(layout: EmailLayout): string | undefined {
  const s = supportParts(layout);
  if (s === undefined) return undefined;
  const link = (href: string, label: string): string => '<a href="' + escapeHtml(href) + '" style="color:' + C.link + ';text-decoration:underline;">' + escapeHtml(label) + '</a>';
  return (
    'Questions? Email ' + link('mailto:' + s.email, s.email) + (s.phone === undefined ? '.' : ' or call ' + link('tel:' + telDigits(s.phone), s.phone) + '.')
  );
}

const isWebUrl = (u: string): boolean => /^https?:\/\/\S+$/i.test(u);

// --- The text part: the same cards, in the same order, as headed sections ---

function renderText(m: Model, alert: Alert, layout: EmailLayout): string {
  const out: string[] = ['GHOST OPERATOR', '', HAPPENED_TITLE.toUpperCase(), m.status];
  if (m.tag !== undefined) out.push('[' + m.tag.words + ']');
  if (m.rows.length > 0) {
    out.push('', FOUND_TITLE.toUpperCase());
    for (const [label, value] of m.rows) out.push(label + ': ' + value);
  }
  if (m.place !== undefined) out.push('', PLACE_TITLE.toUpperCase(), placeSentence(m.place), MAP_BUTTON + ':', mapUrl(m.place));
  out.push('', DO_TITLE.toUpperCase());
  if (m.checks.length > 0) out.push(...m.checks);
  if (m.advice.length > 0) out.push(...m.advice);
  out.push('', m.textLinkLead, alert.url);
  if (m.notes.length > 0) out.push('', ...m.notes);
  out.push('', STAMP_TITLE.toUpperCase(), STAMP_TEXT, '');
  const support = supportLine(layout);
  if (support !== undefined) out.push(support);
  out.push(FOOTER_WHY, FOOTER_STOP, FOOTER_NAME);
  return out.join('\n');
}

// --- The html part: a header and cards ---

const FONT = 'font-family:Arial,Helvetica,sans-serif;';

function renderHtml(m: Model, alert: Alert, layout: EmailLayout): string {
  const e = escapeHtml;
  const base = layout.baseUrl.replace(/\/+$/, '');
  const logo =
    base === ''
      ? ''
      : '<td width="64" style="padding:0 14px 0 0;vertical-align:middle;"><img src="' +
        e(base + LOGO_PATH) +
        '" width="48" height="48" alt="Ghost Operator" style="display:block;border:0;border-radius:10px;width:48px;height:48px;"></td>';
  const header =
    '<tr><td style="padding:0 0 16px 0;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:' + C.headBg +
    ';border-radius:12px;"><tr><td style="padding:14px 20px;"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>' +
    logo +
    '<td style="vertical-align:middle;' + FONT + 'font-size:24px;font-weight:bold;color:' + C.headText + ';">Ghost Operator</td>' +
    '</tr></table></td></tr></table></td></tr>';

  // A rounded white box on the light page. The marker attribute lets a test count the cards.
  const card = (title: string, inner: string, bg: string = C.card, border = '#e5e7eb'): string =>
    '<tr><td style="padding:0 0 16px 0;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" data-card="' + e(title) +
    '" style="background:' + bg + ';border:1px solid ' + border + ';border-radius:12px;"><tr><td style="padding:20px;' + FONT + 'color:' + C.text + ';">' +
    '<h2 style="margin:0 0 12px 0;font-size:24px;line-height:30px;font-weight:bold;' + FONT + 'color:' + C.text + ';">' + e(title) + '</h2>' +
    inner +
    '</td></tr></table></td></tr>';

  const button = (href: string, label: string): string =>
    isWebUrl(href)
      ? '<a href="' + e(href) + '" style="display:block;padding:16px 20px;border-radius:10px;background:' + C.button + ';' + FONT + 'font-size:20px;line-height:26px;font-weight:bold;color:' + C.buttonText +
        ';text-align:center;text-decoration:none;">' + e(label) + '</a>'
      : '<span style="display:block;padding:16px 20px;border-radius:10px;background:' + C.button + ';' + FONT + 'font-size:20px;line-height:26px;font-weight:bold;color:' + C.buttonText + ';text-align:center;">' + e(label) + '</span>';

  const para = (t: string, extra = ''): string => '<p style="margin:0 0 12px 0;font-size:18px;line-height:26px;' + FONT + 'color:' + C.text + ';' + extra + '">' + e(t) + '</p>';

  const tag =
    m.tag === undefined
      ? ''
      : '<p style="margin:4px 0 0 0;"><span style="display:inline-block;padding:8px 16px;border-radius:18px;' + FONT + 'font-size:20px;font-weight:bold;color:' +
        TAG_COLORS[m.tag.tone].fg + ';background:' + TAG_COLORS[m.tag.tone].bg + ';">' + e(m.tag.words) + '</span></p>';
  const happened = card(HAPPENED_TITLE, '<p style="margin:0 0 12px 0;font-size:24px;line-height:32px;font-weight:bold;' + FONT + 'color:' + C.text + ';">' + e(m.status) + '</p>' + tag);

  const found =
    m.rows.length === 0
      ? ''
      : card(
          FOUND_TITLE,
          m.rows
            .map(
              ([label, value]) =>
                '<p style="margin:0 0 14px 0;font-size:18px;line-height:26px;' + FONT + 'color:' + C.muted + ';">' + e(label) +
                '<br><strong style="font-size:18px;' + FONT + 'color:' + C.text + ';">' + e(value) + '</strong></p>',
            )
            .join(''),
        );

  const where =
    m.place === undefined ? '' : card(PLACE_TITLE, para(placeSentence(m.place)) + button(mapUrl(m.place), MAP_BUTTON));

  const checks = m.checks
    .map((c) => '<p style="margin:0 0 10px 0;font-size:20px;line-height:28px;' + FONT + 'color:' + C.text + ';"><span aria-hidden="true">&#10003;</span> ' + e(c) + '</p>')
    .join('');
  const advice = m.advice.map((a) => para(a)).join('');
  const doNow = card(
    DO_TITLE,
    checks +
      advice +
      '<div style="padding:8px 0 0 0;">' + button(alert.url, m.buttonLabel) + '</div>' +
      '<p style="margin:12px 0 0 0;font-size:18px;line-height:26px;' + FONT + 'color:' + C.muted + ';word-break:break-all;">Or copy this link: ' + e(alert.url) + '</p>' +
      m.notes.map((n) => '<p style="margin:12px 0 0 0;font-size:18px;line-height:26px;' + FONT + 'color:' + C.text + ';">' + e(n) + '</p>').join(''),
  );

  const stamp = card(
    STAMP_TITLE,
    '<p style="margin:0;font-size:18px;line-height:26px;' + FONT + 'color:' + C.text + ';"><span aria-hidden="true">&#128737;</span> ' + e(STAMP_TEXT) + '</p>',
    C.card,
    '#c7d2fe',
  );

  const support = supportHtml(layout);
  const footHtml = (inner: string): string => '<p style="margin:0 0 8px 0;font-size:14px;line-height:20px;' + FONT + 'color:' + C.muted + ';">' + inner + '</p>';
  const foot = (t: string): string => footHtml(e(t));
  const footer =
    '<tr><td style="padding:4px 4px 8px 4px;">' + (support === undefined ? '' : footHtml(support)) + foot(FOOTER_WHY) + foot(FOOTER_STOP) + foot(FOOTER_NAME) + '</td></tr>';

  const preheader =
    '<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:' + C.page + ';font-size:1px;line-height:1px;">' + e(m.preheader) + '</div>';

  return (
    '<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<meta name="color-scheme" content="light"><title>' + e(m.subject) + '</title></head>\n' +
    '<body style="margin:0;padding:0;background:' + C.page + ';">' +
    preheader +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:' + C.page + ';"><tr><td align="center" style="padding:16px 8px;">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;">' +
    header + happened + found + where + doNow + stamp + footer +
    '</table></td></tr></table></body></html>'
  );
}
export function renderAlertEmail(alert: Alert, layout: EmailLayout): RenderedEmail {
  const m = modelFor(alert);
  return { subject: m.subject, preheader: m.preheader, html: renderHtml(m, alert, layout), text: renderText(m, alert, layout) };
}
