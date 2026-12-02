// Plain words for decision names shown to people. Internal names such as hold_for_owner never reach the screen.
const WORDS: Readonly<Record<string, string>> = {
  connect: 'connect',
  voicemail: 'voicemail',
  callback: 'callback',
  block: 'block',
  decoy: 'decoy',
  hold_for_owner: 'hold for you',
};

export function plainAction(action: string): string {
  return WORDS[action] ?? action.split('_').join(' ');
}

// --- The call screen (Requirement 28). Every word that is not data lives here, so a test can read them all. ---

// Raw engine words that must never reach the call screen. A test scans the rendered text for these.
export const ENGINE_TERMS: readonly RegExp[] = [
  /\b[a-z]+_[a-z_]+\b/,
  /\brisk (low|medium|high)\b/i,
  /\bhold for owner\b/i,
  /\bStirVerstat\b/i,
  /\bSHAKEN\b/i,
  /\battestation\b/i,
  /\bvoip\b/,
  /\benqueue\b/i,
  /\bwebhook\b/i,
  /\bundefined\b/,
  /\[object /,
];

export function plainVerdict(risk: string): string {
  if (risk === 'low') return 'Looks real';
  if (risk === 'high') return 'Likely a scam';
  return 'Not sure';
}

export type VerdictShape = 'check' | 'question' | 'triangle';
export function verdictShape(risk: string): VerdictShape {
  if (risk === 'low') return 'check';
  if (risk === 'high') return 'triangle';
  return 'question';
}

export function plainTextVerdict(suspicious: boolean): string {
  return suspicious ? 'Likely a scam' : 'No warning signs found';
}

// What the rules really do when the 45 seconds are up. `action` is the recorded timeout action.
export function plainTimeout(action: string, seconds: number): string {
  if (seconds <= 0) {
    return action === 'block'
      ? 'Time is up. The caller is being blocked now.'
      : action === 'callback'
        ? 'Time is up. The caller is being asked for a callback now.'
        : 'Time is up. The call is going to voicemail now.';
  }
  const what = action === 'block' ? 'the caller is blocked' : action === 'callback' ? 'the caller is asked for a callback' : 'the call goes to voicemail';
  return 'If you do nothing, ' + what + ' in ' + seconds + (seconds === 1 ? ' second.' : ' seconds.');
}

const NOT_RUNNING_WHY: Readonly<Record<string, string>> = {
  owner_setting_off: 'it is off in your settings',
  env_off: 'it is not switched on for this server',
  cap_reached: 'the daily limit for the guard was reached',
  timeout: 'it did not start in time',
  error: 'the transcription service reported an error',
  no_callback: 'no transcript arrived',
};

export function plainGuardLine(guard: { readonly status: string; readonly notRunningWhy?: string } | undefined): string {
  if (guard === undefined) return 'Nobody is listening for scam signs on this call. The live call guard is off.';
  if (guard.status === 'running') return 'The ghost is still listening for scam signs.';
  if (guard.status === 'finished') return 'The ghost listened for scam signs during the call.';
  const why = guard.notRunningWhy === undefined ? undefined : NOT_RUNNING_WHY[guard.notRunningWhy];
  return 'Nobody is listening for scam signs on this call' + (why === undefined ? '.' : ': ' + why + '.');
}

const CHOICE_WORDS: Readonly<Record<string, string>> = {
  connect: 'Answer the call',
  voicemail: 'Send to voicemail',
  block: 'Block this number',
};
export function plainChoice(choice: string): string {
  return CHOICE_WORDS[choice] ?? 'Send to voicemail';
}

const LAMP_WORDS: Readonly<Record<string, string>> = {
  dark: 'Lamp dark: nobody is waiting',
  steady: 'Lamp lit: someone is waiting',
  blink_slow: 'Lamp blinking: time is running out',
  blink_fast: 'Lamp blinking fast: almost out of time',
};
export function plainLamp(lamp: string): string {
  return LAMP_WORDS[lamp] ?? LAMP_WORDS['dark'] ?? '';
}

const SLOT_STATUS: Readonly<Record<string, string>> = {
  name: 'Asking who they are',
  target: 'Asking who they want to reach',
  reason: 'Asking why they are calling',
  source: 'Asking how they got your number',
  callback: 'Asking for a number to call back',
};

// The status line, from the last thing the operator said. A line that is not a bank question
// (and not the name greeting) gives a general line, so the status is never a guess.
export function plainStatusFor(lastOperatorLine: string | undefined, bank: readonly { readonly slot: string; readonly text: string }[]): string {
  if (lastOperatorLine === undefined) return 'The ghost is answering';
  const q = bank.find((b) => lastOperatorLine === b.text || lastOperatorLine.endsWith(b.text));
  if (q !== undefined) return SLOT_STATUS[q.slot] ?? 'The ghost is on the line';
  if (/name, or your access code/i.test(lastOperatorLine)) return SLOT_STATUS['name'] ?? '';
  return 'The ghost is on the line';
}
