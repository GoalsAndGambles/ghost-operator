// The spend alarm (Requirement 43.10). A Twilio Usage Trigger posts here when the day's spend passes the value the owner
// set (scripts/usage-trigger.ts). The request must be signed by Twilio as every webhook is. The owner then gets one email,
// at most once a day, no matter how often the route is called.
//
// The email does not depend on the owner's Email alerts switch and is outside the alert email count, because it is the
// message that matters most when something is wrong. It holds no secret and only a value that is a plain number.

import type { IncomingMessage, ServerResponse } from 'node:http';
import { dayKey } from './caps.js';
import { clientKey, readFormBody, sendJson } from './http-util.js';
import type { MailSender } from './alert-providers.js';
import type { RateLimiter } from './rate-limit.js';
import { isValidTwilioSignature } from './twilio-signature.js';

export const USAGE_ALERT_PATH = '/twilio/usage-alert';

export interface UsageAlertDeps {
  readonly now: () => number;
  readonly limiter: RateLimiter;
  // Both are needed to check signatures. Missing means the route is off (503).
  readonly authToken?: string;
  readonly publicBaseUrl?: string;
  // The mail channel and the owner's address (ALERT_EMAIL_TO). Without both nothing is sent.
  readonly mail?: MailSender;
  readonly ownerEmail?: string;
}

const PLAIN_NUMBER = /^\d{1,7}(\.\d{1,4})?$/;

export function spendWords(triggerValue: string | undefined): string {
  const v = (triggerValue ?? '').trim();
  return PLAIN_NUMBER.test(v) ? '$' + v : 'your limit';
}

export function createUsageAlertRoute(deps: UsageAlertDeps) {
  // The UTC day an email was last sent (or is being sent). In memory: a restart can allow one more email that day.
  let sentDay = '';
  return async (req: IncomingMessage, res: ServerResponse, path: string): Promise<boolean> => {
    if (path !== USAGE_ALERT_PATH) return false;
    if (req.method !== 'POST') {
      sendJson(res, 405, { ok: false, error: 'method not allowed' });
      return true;
    }
    if (!deps.limiter.take('usage:' + clientKey(req), deps.now())) {
      sendJson(res, 429, { ok: false, error: 'too many requests' });
      return true;
    }
    if (deps.authToken === undefined || deps.authToken === '' || deps.publicBaseUrl === undefined || deps.publicBaseUrl === '') {
      sendJson(res, 503, { ok: false, error: 'The spend alarm is off. Set TWILIO_AUTH_TOKEN and PUBLIC_BASE_URL to turn it on.' });
      return true;
    }
    const form = await readFormBody(req);
    if (!form.ok) {
      sendJson(res, form.status, { ok: false, error: form.error });
      return true;
    }
    const sig = req.headers['x-twilio-signature'];
    const url = deps.publicBaseUrl.replace(/\/+$/, '') + USAGE_ALERT_PATH;
    if (!isValidTwilioSignature(deps.authToken, url, form.fields, typeof sig === 'string' ? sig : undefined)) {
      sendJson(res, 403, { ok: false, error: 'bad signature' });
      return true;
    }
    const today = dayKey(deps.now());
    const to = deps.ownerEmail?.trim() ?? '';
    if (deps.mail === undefined || to === '' || sentDay === today) {
      sendJson(res, 200, { ok: true, emailed: false });
      return true;
    }
    // Claimed before the send, so two requests at once cannot both send.
    sentDay = today;
    try {
      await deps.mail.send(to, {
        subject: 'Twilio spend passed ' + spendWords(form.fields['TriggerValue']) + ' today',
        text: 'Twilio spend passed ' + spendWords(form.fields['TriggerValue']) + ' today. Open the Twilio console.',
      });
      sendJson(res, 200, { ok: true, emailed: true });
    } catch {
      // A failed send does not use up the day.
      sentDay = '';
      sendJson(res, 200, { ok: true, emailed: false });
    }
    return true;
  };
}
