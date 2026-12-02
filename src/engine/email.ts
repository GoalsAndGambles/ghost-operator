// Plain-text red flags for a pasted email (Requirement 31). The email is only ever read as a string. It reuses
// reviewText (links, pressure, urgency, "verify your account") and adds the signs that only an email has: a display
// name that names a brand while the address does not match, a sender domain that copies a brand, a reply-to that
// differs from the sender (only when headers were pasted), a gift card or wire ask, and a risky attachment.
//
// Pure: no I/O. Nothing is fetched, opened or previewed. This module does not touch any mailbox.

import { DEFAULT_BRANDS, registrableDomain, reviewText } from './sms-flags.js';
import type { ReviewOptions, SmsFlag, SmsReview } from './sms-flags.js';
import { stripDashes } from './text.js';

export const MAX_EMAIL_BODY = 5000;
export const MAX_EMAIL_SUBJECT = 300;
export const MAX_EMAIL_HEADERS = 4000;

export interface EmailInput {
  readonly from: string;
  readonly subject: string;
  readonly body: string;
  // Pasted header lines, optional. Only these can show a reply-to.
  readonly headers?: string;
}

export interface Sender {
  readonly name: string;
  readonly address: string;
  readonly domain: string;
}

export interface EmailReview extends SmsReview {
  readonly sender: Sender;
  readonly replyTo?: string;
}

// A file that can hold harmful code, named in the text. HTML files count only next to the word "attach".
export const ATTACHMENT_RE = /\b[\w.-]+\.(?:zip|rar|7z|exe|scr|iso|lnk|docm|xlsm|js|vbs|jar)\b/i;
const HTML_FILE_RE = /\b[\w.-]+\.html?\b/i;
const ATTACH_WORD = /attach/i;
const GIFT_WIRE_RE = /\bgift cards?\b|\bwire (?:the|me|us|a|your|funds|money)\b|\bwire transfers?\b|\bwestern union\b|\bmoneygram\b|\bwire\b[^.!?]{0,20}\b(?:deposit|funds|account|payment)\b/i;

export function parseSender(raw: string): Sender {
  const s = raw.trim();
  const angle = /^(.*?)<([^<>]*)>\s*$/.exec(s);
  let name: string;
  let address = '';
  if (angle !== null) {
    name = (angle[1] ?? '').trim().replace(/^"|"$/g, '').trim();
    address = (angle[2] ?? '').trim().toLowerCase();
  } else if (/^[^\s@<>]+@[^\s@<>]+$/.test(s)) {
    name = '';
    address = s.toLowerCase();
  } else {
    name = s;
  }
  if (!/^[^\s@]+@[^\s@]+$/.test(address)) address = '';
  const domain = address === '' ? '' : address.slice(address.lastIndexOf('@') + 1);
  return { name, address, domain };
}

function headerValue(headers: string | undefined, name: string): string {
  if (headers === undefined) return '';
  const m = new RegExp('^' + name + ':[ \\t]*(.+)$', 'im').exec(headers.slice(0, MAX_EMAIL_HEADERS));
  return m?.[1]?.trim() ?? '';
}

export function reviewEmail(input: EmailInput, options: ReviewOptions = {}): EmailReview {
  const brands = options.brands ?? DEFAULT_BRANDS;
  const headers = input.headers;
  const fromLine = input.from.trim() !== '' ? input.from : headerValue(headers, 'from');
  const sender = parseSender(fromLine.slice(0, 300));
  const subject = input.subject.slice(0, MAX_EMAIL_SUBJECT);
  const body = input.body.slice(0, MAX_EMAIL_BODY);
  const whole = subject + '\n' + body;

  // File names such as setup.exe look like web names to the link reader, so they are taken out before it reads.
  const attachment = ATTACHMENT_RE.exec(whole)?.[0] ?? (ATTACH_WORD.test(whole) ? HTML_FILE_RE.exec(whole)?.[0] : undefined);
  const readable = whole.replace(new RegExp(ATTACHMENT_RE.source, 'gi'), ' ');
  const base = reviewText(readable, options);

  const flags: SmsFlag[] = [...base.flags];
  const senderReg = sender.domain === '' ? '' : registrableDomain(sender.domain);

  const tokens = sender.name.toLowerCase().split(/[^a-z0-9]+/).filter((t) => t !== '');
  const compact = tokens.join('');
  for (const b of brands) {
    const named = tokens.includes(b.name) || (b.name.length >= 6 && compact.includes(b.name));
    if (named && sender.domain !== '' && !b.domains.includes(senderReg)) {
      flags.push({ id: 'display-brand:' + b.name, text: 'The sender name says ' + b.name + ', but the address is at ' + stripDashes(sender.domain) + ', not ' + b.domains.join(' or ') + '.' });
      break;
    }
  }
  if (sender.domain !== '') {
    for (const b of brands) {
      if (sender.domain.split(/[.-]/).includes(b.name) && !b.domains.includes(senderReg)) {
        flags.push({ id: 'sender-lookalike:' + b.name, text: 'The sender address ' + stripDashes(sender.domain) + ' mentions ' + b.name + ' but is not ' + b.domains.join(' or ') + '.' });
        break;
      }
    }
  }

  const replyTo = parseSender(headerValue(headers, 'reply-to')).address;
  if (replyTo !== '' && sender.domain !== '' && registrableDomain(replyTo.slice(replyTo.lastIndexOf('@') + 1)) !== senderReg) {
    flags.push({ id: 'reply-to', text: 'Replies would go to ' + stripDashes(replyTo) + ', which is a different place than the sender.' });
  }

  if (GIFT_WIRE_RE.test(whole)) flags.push({ id: 'gift-wire', text: 'The email asks for gift cards or a wire transfer.' });
  if (attachment !== undefined) {
    flags.push({ id: 'attachment', text: 'The email mentions an attachment that can hold harmful files (' + stripDashes(attachment.toLowerCase()) + ').' });
  }

  return {
    domains: base.domains,
    phones: base.phones,
    pressure: base.pressure,
    flags,
    suspicious: flags.length > 0,
    sender,
    ...(replyTo !== '' ? { replyTo } : {}),
  };
}
