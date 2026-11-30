// Voice webhooks for the Ghost Operator number (task 5). Twilio posts every
// step of a call to /voice/<route>. This file is only the HTTP side:
//
//  - Only POST. Unsigned or wrongly signed requests are refused (403), as in
//    Requirement 1.1. With no auth token or public URL the routes are off (503):
//    they never run unchecked.
//  - Twilio signs the full URL it requested (query string included) plus the
//    form fields, so the check uses PUBLIC_BASE_URL plus the request path and query.
//  - The answer is always TwiML. If anything throws, the caller is still
//    offered a voicemail rather than dropped.
//
// What happens in each step is in src/telephony/flow.ts.

import type { IncomingMessage, ServerResponse } from 'node:http';
import { isVoiceRoute, type CallFlow } from '../telephony/flow.js';
import * as tw from '../telephony/twiml.js';
import { clientKey, readFormBody, sendJson } from './http-util.js';
import type { RateLimiter } from './rate-limit.js';
import { isValidTwilioSignature } from './twilio-signature.js';

export const VOICE_PREFIX = '/voice/';

export interface VoiceRouteDeps {
  readonly flow: CallFlow;
  readonly limiter: RateLimiter;
  readonly now: () => number;
  // Both are needed to check signatures. Missing means the routes are off.
  readonly authToken?: string;
  readonly publicBaseUrl?: string;
}

function sendTwiml(res: ServerResponse, status: number, body: string): void {
  res.writeHead(status, { 'content-type': 'text/xml; charset=utf-8', 'cache-control': 'no-store' });
  res.end(body);
}

export function createVoiceRoutes(deps: VoiceRouteDeps) {
  return async (req: IncomingMessage, res: ServerResponse, path: string): Promise<boolean> => {
    if (!path.startsWith(VOICE_PREFIX)) return false;
    const name = path.slice(VOICE_PREFIX.length);
    if (!isVoiceRoute(name)) {
      sendJson(res, 404, { ok: false, error: 'not found' });
      return true;
    }
    if (req.method !== 'POST') {
      sendJson(res, 405, { ok: false, error: 'method not allowed' });
      return true;
    }
    if (!deps.limiter.take('voice:' + clientKey(req), deps.now())) {
      sendJson(res, 429, { ok: false, error: 'too many requests' });
      return true;
    }
    if (deps.authToken === undefined || deps.authToken === '' || deps.publicBaseUrl === undefined || deps.publicBaseUrl === '') {
      sendJson(res, 503, { ok: false, error: 'The voice webhooks are off. Set TWILIO_AUTH_TOKEN and PUBLIC_BASE_URL to turn them on.' });
      return true;
    }
    const form = await readFormBody(req);
    if (!form.ok) {
      sendJson(res, form.status, { ok: false, error: form.error });
      return true;
    }
    const target = req.url ?? path;
    const sig = req.headers['x-twilio-signature'];
    const signedUrl = deps.publicBaseUrl.replace(/\/+$/, '') + target;
    if (!isValidTwilioSignature(deps.authToken, signedUrl, form.fields, typeof sig === 'string' ? sig : undefined)) {
      sendJson(res, 403, { ok: false, error: 'bad signature' });
      return true;
    }
    const query = new URL(target, 'http://localhost').searchParams;
    try {
      sendTwiml(res, 200, await deps.flow.handle(name, query, form.fields));
    } catch {
      // Never drop a caller on a server error: offer a voicemail.
      const base = deps.publicBaseUrl.replace(/\/+$/, '');
      sendTwiml(
        res,
        200,
        tw.response(
          tw.say('Sorry, something went wrong on our side. Please leave a message after the tone.'),
          tw.record({ maxLength: 120, finishOnKey: '#', playBeep: 'true', action: base + '/voice/voicemail-done' }),
          tw.hangup(),
        ),
      );
    }
    return true;
  };
}
