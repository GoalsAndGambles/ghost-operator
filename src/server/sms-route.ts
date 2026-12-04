// SMS webhook for the Ghost Operator screening number (task 8, Requirements 9.1
// to 9.7). Twilio posts every incoming text to /sms/incoming.
//
// Safety rules in this file:
//  - Unsigned or wrongly signed requests are refused (403). With no auth token or
//    public URL configured the route is off (503): it never runs unchecked.
//  - The text is only read as a string. No link in it is fetched, opened or
//    previewed, and this module never calls fetch itself.
//  - No text is sent unless the reply policy in owner/sms-reply.ts says so and a
//    sender was configured. None exists in this repository.
//  - The response is an empty TwiML document, so Twilio does not auto-reply.

import type { IncomingMessage, ServerResponse } from 'node:http';
import { isStopKeyword, extractPhones } from '../engine/sms-flags.js';
import type { Brand } from '../engine/sms-flags.js';
import { lookupNumber, type LookupSet } from '../lookup/index.js';
import { buildCodesPausedAlert, type Alerter } from '../owner/alerts.js';
import { listMatchFor, normalizeNumber } from '../owner/lists.js';
import type { CommandRunner } from '../owner/command-runner.js';
import { dispatchReply, type SmsReplyConfig, type SmsSender } from '../owner/sms-reply.js';
import { ingestText, MAX_LOOKUP_NUMBERS_IN_TEXT, recordReplyOutcome, redactCode } from '../owner/texts.js';
import type { TextLookup } from '../owner/texts.js';
import { clientKey, readFormBody, sendJson } from './http-util.js';
import type { RateLimiter } from './rate-limit.js';
import type { Meter } from './meter.js';
import type { OwnerStore } from './store.js';
import { isValidTwilioSignature } from './twilio-signature.js';

export const SMS_PATH = '/sms/incoming';

export interface SmsRouteDeps {
  readonly store: OwnerStore;
  readonly now: () => number;
  readonly limiter: RateLimiter;
  // Both are needed to check signatures. Missing means the route is off.
  readonly authToken?: string;
  readonly publicBaseUrl?: string;
  readonly replyConfig: SmsReplyConfig;
  readonly sender?: SmsSender;
  readonly lookups?: LookupSet;
  // Called before a lookup that would use the network (the daily lookup cap).
  readonly allowLookup?: () => boolean;
  readonly alerter?: Alerter;
  readonly badDomains?: ReadonlySet<string>;
  readonly brands?: readonly Brand[];
  // Owner text commands (Requirement 41). A text From this number goes to the runner instead of being screened.
  readonly ownerNumber?: string;
  readonly commands?: CommandRunner;
  // Texts an hour for one sender (Requirement 43.9). Absent means no limit.
  readonly senderMeter?: Meter;
}

const EMPTY_TWIML = '<?xml version="1.0" encoding="UTF-8"?><Response></Response>';

async function lookupFor(deps: SmsRouteDeps, number: string, now: number): Promise<TextLookup> {
  const r = await lookupNumber(deps.lookups ?? {}, number, now, { allow: deps.allowLookup });
  return { facts: r.facts, missing: r.missing };
}

export function createSmsRoutes(deps: SmsRouteDeps) {
  return async (req: IncomingMessage, res: ServerResponse, path: string): Promise<boolean> => {
    if (path !== SMS_PATH) return false;
    if (req.method !== 'POST') {
      sendJson(res, 405, { ok: false, error: 'method not allowed' });
      return true;
    }
    if (!deps.limiter.take('sms:' + clientKey(req), deps.now())) {
      sendJson(res, 429, { ok: false, error: 'too many requests' });
      return true;
    }
    if (deps.authToken === undefined || deps.authToken === '' || deps.publicBaseUrl === undefined || deps.publicBaseUrl === '') {
      sendJson(res, 503, { ok: false, error: 'The text webhook is off. Set TWILIO_AUTH_TOKEN and PUBLIC_BASE_URL to turn it on.' });
      return true;
    }
    const form = await readFormBody(req);
    if (!form.ok) {
      sendJson(res, form.status, { ok: false, error: form.error });
      return true;
    }
    const sig = req.headers['x-twilio-signature'];
    const url = deps.publicBaseUrl.replace(/\/+$/, '') + SMS_PATH;
    if (!isValidTwilioSignature(deps.authToken, url, form.fields, typeof sig === 'string' ? sig : undefined)) {
      sendJson(res, 403, { ok: false, error: 'bad signature' });
      return true;
    }

    const rawFrom = (form.fields['From'] ?? '').trim();
    const sid = (form.fields['MessageSid'] ?? form.fields['SmsMessageSid'] ?? '').trim();
    const body = form.fields['Body'] ?? '';
    if (rawFrom === '' || !/^[A-Za-z0-9]{6,64}$/.test(sid)) {
      sendJson(res, 400, { ok: false, error: 'missing From or MessageSid' });
      return true;
    }
    const from = normalizeNumber(rawFrom) ?? rawFrom.slice(0, 20);
    const now = deps.now();

    // Requirement 41.1: a signed text from the owner's own number is a possible command, not a text to screen. The number can
    // be faked, so it only reaches the runner; the runner needs a live reference before it changes anything.
    if (deps.ownerNumber !== undefined && deps.commands !== undefined && from === deps.ownerNumber) {
      await deps.commands.run(sid, body);
      res.writeHead(200, { 'content-type': 'text/xml; charset=utf-8', 'cache-control': 'no-store' });
      res.end(EMPTY_TWIML);
      return true;
    }

    // Requirement 43.9: one sender is limited to a number of texts an hour. Past it the text is answered with the empty document
    // and nothing else: no lookup, no stored text, no alert. A repeated delivery of a stored text is not counted.
    if (deps.senderMeter !== undefined && deps.store.get().texts[sid] === undefined && !deps.senderMeter.take('from:' + from, now)) {
      res.writeHead(200, { 'content-type': 'text/xml; charset=utf-8', 'cache-control': 'no-store' });
      res.end(EMPTY_TWIML);
      return true;
    }

    // Look up the sender and the numbers in the text, unless the text will not
    // be screened (STOP, block list, already stored). Facts missing is fine.
    const state0 = deps.store.get();
    const skip = state0.texts[sid] !== undefined || isStopKeyword(body) || listMatchFor(state0, from) === 'block';
    let sender: TextLookup | undefined;
    const numbersInText: { number: string; lookup: TextLookup }[] = [];
    if (!skip) {
      sender = await lookupFor(deps, from, now);
      const nums = extractPhones(redactCode(body).text).filter((n) => n !== from).slice(0, MAX_LOOKUP_NUMBERS_IN_TEXT);
      for (const n of nums) numbersInText.push({ number: n, lookup: await lookupFor(deps, n, now) });
    }

    // Re-read the state after the awaits so a change made meanwhile is kept.
    const result = ingestText(
      deps.store.get(),
      { id: sid, from, body, now },
      { sender, numbersInText, replyConfig: deps.replyConfig, badDomains: deps.badDomains, brands: deps.brands },
    );
    if (!result.duplicate) {
      deps.store.set(result.state);
      // Requirement 35.6: a wrong code in a text started the pause on codes. Once for each pause; no number, name or code in it.
      if (result.codesPausedNow && deps.alerter !== undefined) {
        try {
          await deps.alerter.alert(buildCodesPausedAlert({ baseUrl: deps.publicBaseUrl, ...(result.pauseMs === undefined ? {} : { pauseMs: result.pauseMs }) }));
        } catch {
          // An alert failure never stops the text from being stored.
        }
      }
      if (result.notifyOwner && deps.alerter !== undefined) {
        const base = deps.publicBaseUrl.replace(/\/+$/, '');
        try {
          // The alert carries no number and no text: it goes through third parties.
          await deps.alerter.alert({
            title: 'A text from someone you trust',
            body: 'A trusted sender texted the screening number. Open your dashboard to read it.',
            url: base + '/owner.html',
          });
        } catch {
          // An alert failure never stops the text from being stored.
        }
      }
      if (result.reply.send) {
        const status = await dispatchReply(deps.sender, result.reply);
        if (status === 'sent' || status === 'failed' || status === 'no_sender') {
          deps.store.set(recordReplyOutcome(deps.store.get(), sid, status, deps.now()));
        }
      }
    }
    res.writeHead(200, { 'content-type': 'text/xml; charset=utf-8', 'cache-control': 'no-store' });
    res.end(EMPTY_TWIML);
    return true;
  };
}
