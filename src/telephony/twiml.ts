// TwiML builders (task 5). Pure string builders. Every spoken line and every
// attribute value is XML-escaped, and dashes are turned into spaces so no
// spoken line ever has an em dash (tech steering). Words the caller said are
// only ever passed in as text, so they cannot add a tag.

const DASHES = /[\u2014\u2013]/g;
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

export function escapeXml(text: string): string {
  return text
    .replace(DASHES, ' ')
    .replace(CONTROL, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export type Attrs = Readonly<Record<string, string | number | undefined>>;

function attrString(attrs: Attrs): string {
  return Object.entries(attrs)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => ' ' + k + '="' + escapeXml(String(v)) + '"')
    .join('');
}

function el(tag: string, attrs: Attrs = {}, inner = ''): string {
  return inner === '' ? '<' + tag + attrString(attrs) + '/>' : '<' + tag + attrString(attrs) + '>' + inner + '</' + tag + '>';
}

export const response = (...parts: readonly string[]): string =>
  '<?xml version="1.0" encoding="UTF-8"?><Response>' + parts.join('') + '</Response>';

export const say = (text: string): string => el('Say', {}, escapeXml(text));
export const pause = (seconds: number): string => el('Pause', { length: seconds });
export const play = (url: string): string => el('Play', {}, escapeXml(url));
export const hangup = (): string => el('Hangup');
export const leave = (): string => el('Leave');
export const redirect = (url: string): string => el('Redirect', { method: 'POST' }, escapeXml(url));

export function gather(attrs: Attrs, ...inner: readonly string[]): string {
  return el('Gather', { method: 'POST', ...attrs }, inner.join(''));
}

export function enqueue(name: string, attrs: Attrs): string {
  return el('Enqueue', { method: 'POST', waitUrlMethod: 'POST', ...attrs }, escapeXml(name));
}

export const queue = (name: string): string => el('Queue', {}, escapeXml(name));

// Real-time transcription of one track (the live call guard). Text only: no audio is kept.
export const startTranscription = (attrs: Attrs): string => el('Start', {}, el('Transcription', attrs));

export function dial(attrs: Attrs, ...inner: readonly string[]): string {
  return el('Dial', { method: 'POST', ...attrs }, inner.join(''));
}

export function number(num: string, attrs: Attrs = {}): string {
  return el('Number', { method: 'POST', ...attrs }, escapeXml(num));
}

export function record(attrs: Attrs): string {
  return el('Record', { method: 'POST', ...attrs });
}

// "+14045550100" is read as "4, 0, 4, 5, 5, 5, 0, 1, 0, 0" so a number is
// spoken digit by digit. A US number drops the country code.
export function speakDigits(num: string): string {
  let d = num.replace(/\D/g, '');
  if (d.length === 11 && d.startsWith('1')) d = d.slice(1);
  return d.split('').join(', ');
}
