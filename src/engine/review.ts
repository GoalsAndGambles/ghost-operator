import type { ReviewCheckResult, Signals } from './types.js';
import { stripDashes } from './text.js';

// Build the review-card text from the signals. Only present fields are emitted,
// and every external string is dash-stripped so the text never contains an em
// dash. Area is always "Number issued in", never "calling from". FTC numbers
// carry the "unverified consumer reports" label and a date range.
export function buildReviewText(signals: Signals): string {
  const lines: string[] = [];
  lines.push('Caller: ' + signals.from);
  lines.push('Caller ID verification: ' + signals.stir);
  if (signals.lineType) lines.push('Line type: ' + signals.lineType);
  if (signals.carrier) lines.push('Carrier: ' + stripDashes(signals.carrier));
  if (signals.callerName) lines.push('Caller name: ' + stripDashes(signals.callerName));
  if (signals.issuedIn) lines.push('Number issued in: ' + stripDashes(signals.issuedIn));
  if (signals.ftc) {
    lines.push(
      'FTC complaints: ' +
        signals.ftc.count +
        ' unverified consumer reports from ' +
        signals.ftc.first +
        ' to ' +
        signals.ftc.last +
        '.',
    );
    lines.push('FTC subjects: ' + signals.ftc.subjects.map(stripDashes).join(', ') + '.');
  }
  if (signals.watchList) {
    lines.push('Scam Watch: on the watch list (' + stripDashes(signals.watchList.reason) + ').');
  }
  if (signals.listMatch) lines.push('List: ' + signals.listMatch + '.');
  if (signals.accessCode) lines.push('Access code used: ' + signals.accessCode.name + '.');
  if (signals.stated && signals.stated.pressure.length > 0) {
    lines.push(
      'Pressure tactic matched: ' + signals.stated.pressure.map(stripDashes).join(', ') + '.',
    );
  }
  if (signals.evasive) lines.push('The caller was evasive.');
  return lines.join('\n');
}

function norm(s: string): string {
  return s.trim().toLowerCase().replace(/[\u2014\u2013.]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function sameText(a: string, b: string): boolean {
  return norm(a) === norm(b);
}

// Normalize a comma-separated phrase the same way on both sides of the
// comparison: strip dashes and trailing periods, collapse spaces, lowercase.
function cleanPhrase(p: string): string {
  return stripDashes(p).replace(/[.\s]+$/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function lineValue(text: string, label: string): string | undefined {
  const re = new RegExp(escapeRegex(label) + '\\s*([^\\n]*)', 'i');
  const m = text.match(re);
  if (m === null || m[1] === undefined) return undefined;
  const v = m[1].trim();
  return v;
}

function splitPhrases(value: string): string[] {
  return value
    .split(',')
    .map((p) => cleanPhrase(p))
    .filter((p) => p.length > 0);
}

// Check proposed review text against the signals. It rejects em dashes, the
// phrase "calling from", and any fact that is not present in the signals
// (Requirement 2.4, 2.5 and the grounding rules).
export function checkReview(text: string, signals: Signals): ReviewCheckResult {
  if (text.includes('\u2014') || text.includes('\u2013')) {
    return { ok: false, reason: 'Review text contains a dash that is not a plain hyphen.' };
  }
  if (/\bcalling from\b/i.test(text)) {
    return { ok: false, reason: 'Review text says "calling from". Use "number issued in" instead.' };
  }

  const caller = lineValue(text, 'Caller:');
  if (caller !== undefined && caller !== signals.from) {
    return { ok: false, reason: 'Review text states a caller number that is not in the signals.' };
  }

  const stir = lineValue(text, 'Caller ID verification:');
  if (stir !== undefined && stir !== signals.stir) {
    return { ok: false, reason: 'Review text states a caller ID rating that is not in the signals.' };
  }

  const lineType = lineValue(text, 'Line type:');
  if (lineType !== undefined) {
    if (!signals.lineType || !sameText(lineType, signals.lineType)) {
      return { ok: false, reason: 'Review text states a line type that is not in the signals.' };
    }
  }

  const area = lineValue(text, 'Number issued in:');
  if (area !== undefined) {
    if (!signals.issuedIn || !sameText(area, signals.issuedIn)) {
      return { ok: false, reason: 'Review text states a number location that is not in the signals.' };
    }
  }

  const carrier = lineValue(text, 'Carrier:');
  if (carrier !== undefined) {
    if (!signals.carrier || !sameText(carrier, signals.carrier)) {
      return { ok: false, reason: 'Review text states a carrier that is not in the signals.' };
    }
  }

  const callerName = lineValue(text, 'Caller name:');
  if (callerName !== undefined) {
    if (!signals.callerName || !sameText(callerName, signals.callerName)) {
      return { ok: false, reason: 'Review text names a caller that is not in the signals.' };
    }
  }

  const countMatch = text.match(/(\d+)\s+unverified consumer reports/i);
  const anyReportMention = /\b\d+\s+(consumer\s+)?(reports|complaints)\b/i.test(text);
  if (countMatch !== null && countMatch[1] !== undefined) {
    const claimed = Number(countMatch[1]);
    if (!signals.ftc || signals.ftc.count !== claimed) {
      return { ok: false, reason: 'Review text states a complaint count that is not in the signals.' };
    }
    if (!/from\s+\S+\s+to\s+\S+/.test(text)) {
      return { ok: false, reason: 'Review text shows FTC numbers without a date range.' };
    }
  } else if (anyReportMention) {
    return { ok: false, reason: 'Review text shows FTC numbers without the "unverified consumer reports" label.' };
  }

  const subjectsLine = lineValue(text, 'FTC subjects:');
  if (subjectsLine !== undefined) {
    if (!signals.ftc) {
      return { ok: false, reason: 'Review text states FTC subjects that are not in the signals.' };
    }
    const claimed = splitPhrases(subjectsLine);
    const signalSet = new Set(signals.ftc.subjects.map(cleanPhrase));
    for (const c of claimed) {
      if (!signalSet.has(c)) {
        return { ok: false, reason: 'Review text states an FTC subject that is not in the signals.' };
      }
    }
  }

  const watch = lineValue(text, 'Scam Watch:');
  if (watch !== undefined) {
    const reasonMatch = watch.match(/\(([^)]*)\)/);
    if (reasonMatch === null || reasonMatch[1] === undefined) {
      return { ok: false, reason: 'Review text states a watch-list entry without a reason.' };
    }
    if (!signals.watchList || !sameText(reasonMatch[1], signals.watchList.reason)) {
      return { ok: false, reason: 'Review text states a watch-list reason that is not in the signals.' };
    }
  }

  const list = lineValue(text, 'List:');
  if (list !== undefined) {
    const cleaned = list.replace(/[.\s]+$/g, '').trim().toLowerCase();
    if (cleaned !== 'allow' && cleaned !== 'block') {
      return { ok: false, reason: 'Review text states a list match that is not in the signals.' };
    }
    if (signals.listMatch !== cleaned) {
      return { ok: false, reason: 'Review text states a list match that is not in the signals.' };
    }
  }

  const code = lineValue(text, 'Access code used:');
  if (code !== undefined) {
    const cleaned = code.replace(/[.\s]+$/g, '').trim();
    if (!signals.accessCode || !sameText(cleaned, signals.accessCode.name)) {
      return { ok: false, reason: 'Review text states an access code that is not in the signals.' };
    }
  }

  const pressure = lineValue(text, 'Pressure tactic matched:');
  if (pressure !== undefined) {
    const phrases = splitPhrases(pressure);
    const signalPhrases = signals.stated?.pressure ?? [];
    if (signalPhrases.length === 0) {
      return { ok: false, reason: 'Review text states a pressure tactic that is not in the signals.' };
    }
    const signalSet = new Set(signalPhrases.map(cleanPhrase));
    for (const phrase of phrases) {
      if (!signalSet.has(phrase)) {
        return { ok: false, reason: 'Review text states a pressure phrase that is not in the signals.' };
      }
    }
  }

  if (text.includes('The caller was evasive.') && !signals.evasive) {
    return { ok: false, reason: 'Review text says the caller was evasive, but the signals do not.' };
  }

  return { ok: true };
}
