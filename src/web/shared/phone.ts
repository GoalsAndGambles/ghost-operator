// Phone numbers for reading (Requirement 45.13). Display only: the raw E.164 number stays in data, links, API calls and logs.
// Pure: no DOM, no I/O.

// Country calling codes with two digits. One digit codes are 1 and 7. Every other code is three digits.
const TWO_DIGIT = new Set([
  '20', '27', '30', '31', '32', '33', '34', '36', '39', '40', '41', '43', '44', '45', '46', '47', '48', '49',
  '51', '52', '53', '54', '55', '56', '57', '58', '60', '61', '62', '63', '64', '65', '66', '81', '82', '84', '86',
  '90', '91', '92', '93', '94', '95', '98',
]);

const E164 = /^\+[1-9]\d{7,14}$/;
const US = /^\+1(\d{3})(\d{3})(\d{4})$/;

function countryCodeLength(digits: string): number {
  if (digits.startsWith('1') || digits.startsWith('7')) return 1;
  return TWO_DIGIT.has(digits.slice(0, 2)) ? 2 : 3;
}

// Groups of three from the left until at most five digits are left, which stay together (207 946 0958, 291 234 567).
function group(rest: string): string {
  const parts: string[] = [];
  let left = rest;
  while (left.length > 5) {
    parts.push(left.slice(0, 3));
    left = left.slice(3);
  }
  parts.push(left);
  return parts.join(' ');
}

// (404) 555-0155 for a US number, +44 207 946 0958 for others. Anything that is not a plain E.164 number comes back unchanged.
export function formatPhone(raw: string): string {
  const us = US.exec(raw);
  if (us !== null) return '(' + us[1] + ') ' + us[2] + '-' + us[3];
  if (!E164.test(raw)) return raw;
  const digits = raw.slice(1);
  const cc = countryCodeLength(digits);
  return '+' + digits.slice(0, cc) + ' ' + group(digits.slice(cc));
}

function esc(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

// The number as HTML: the formatted text that never breaks across lines, with the raw number in data-e164.
// A value that is not a number is only escaped.
export function phoneHtml(raw: string): string {
  const shown = formatPhone(raw);
  if (shown === raw) return esc(raw);
  return '<span class="phone-num" data-e164="' + esc(raw) + '">' + esc(shown) + '</span>';
}

// Every +1 number in a sentence, formatted. Other text is left alone.
export function formatPhonesInText(text: string): string {
  return text.replace(/\+1\d{10}(?!\d)/g, (m) => formatPhone(m));
}
