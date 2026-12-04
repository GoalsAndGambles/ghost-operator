// Twilio REST adapter (task 5). The three things the live call path asks of the
// Twilio API: move a live call to new TwiML (the owner's decision acts on the
// caller within 2 seconds, Requirement 6.4), place the Connect call to the owner,
// and start recording a decoy call.
//
// The network goes through one injectable function, so tests pass a recording
// function and never reach Twilio. Only `realRestFetcher` calls the global
// fetch, and only the server entry builds an adapter with it, and only when
// TWILIO_ACCOUNT_SID and TWILIO_AUTH_TOKEN are set. Errors never carry the URL,
// the account id, the token or a response body.

export interface RestResponse {
  readonly status: number;
}

export interface RestInit {
  readonly method: 'POST';
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
  readonly signal: AbortSignal;
}

export type RestFetcher = (url: string, init: RestInit) => Promise<RestResponse>;

export const realRestFetcher: RestFetcher = async (url, init) => {
  const res = await fetch(url, { method: init.method, headers: { ...init.headers }, body: init.body, signal: init.signal });
  return { status: res.status };
};

export interface CreateCallParams {
  readonly to: string;
  readonly from: string;
  readonly url: string;
  readonly statusCallback: string;
  readonly timeoutSec: number;
  // The longest the call may last, in seconds (Twilio TimeLimit). Absent means Twilio's own default.
  readonly timeLimitSec?: number;
}

export interface TwilioRest {
  redirectCall(callSid: string, url: string): Promise<void>;
  createCall(params: CreateCallParams): Promise<void>;
  startRecording(callSid: string, statusCallback: string): Promise<void>;
  // End a live call. Used only when the owner taps "End the call" on a guard warning.
  endCall(callSid: string): Promise<void>;
}

export const REST_TIMEOUT_MS = 5000;

export class RestError extends Error {
  readonly status: number;
  constructor(status: number) {
    super('twilio rest failed with status ' + String(status));
    this.name = 'RestError';
    this.status = status;
  }
}

const SID = /^[A-Za-z0-9]{6,64}$/;

export function createTwilioRest(params: { accountSid: string; authToken: string; fetcher?: RestFetcher; timeoutMs?: number }): TwilioRest {
  const { accountSid, authToken } = params;
  if (!SID.test(accountSid)) throw new Error('The Twilio account id has characters that are not allowed.');
  const fetcher = params.fetcher ?? realRestFetcher;
  const timeoutMs = params.timeoutMs ?? REST_TIMEOUT_MS;
  const root = 'https://api.twilio.com/2010-04-01/Accounts/' + accountSid;
  const auth = 'Basic ' + Buffer.from(accountSid + ':' + authToken, 'utf8').toString('base64');

  async function post(path: string, form: Readonly<Record<string, string>>): Promise<void> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetcher(root + path, {
        method: 'POST',
        headers: { authorization: auth, 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams(form).toString(),
        signal: controller.signal,
      });
      if (res.status < 200 || res.status >= 300) throw new RestError(res.status);
    } catch (e) {
      if (e instanceof RestError) throw e;
      throw new RestError(0);
    } finally {
      clearTimeout(timer);
    }
  }

  const checkSid = (callSid: string): void => {
    if (!SID.test(callSid)) throw new RestError(0);
  };

  return {
    async redirectCall(callSid, url) {
      checkSid(callSid);
      await post('/Calls/' + callSid + '.json', { Url: url, Method: 'POST' });
    },
    async createCall(p) {
      await post('/Calls.json', {
        To: p.to,
        From: p.from,
        Url: p.url,
        Method: 'POST',
        StatusCallback: p.statusCallback,
        StatusCallbackMethod: 'POST',
        StatusCallbackEvent: 'completed',
        Timeout: String(p.timeoutSec),
        ...(p.timeLimitSec === undefined ? {} : { TimeLimit: String(p.timeLimitSec) }),
      });
    },
    async endCall(callSid) {
      checkSid(callSid);
      await post('/Calls/' + callSid + '.json', { Status: 'completed' });
    },
    async startRecording(callSid, statusCallback) {
      checkSid(callSid);
      await post('/Calls/' + callSid + '/Recordings.json', {
        RecordingStatusCallback: statusCallback,
        RecordingStatusCallbackMethod: 'POST',
        RecordingStatusCallbackEvent: 'completed',
      });
    },
  };
}
