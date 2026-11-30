// Setup wizard content (task 7, Requirements 8.1, 8.2, 8.3). Pure: the wizard
// page asks this module for its steps. The Ghost Operator number is passed in
// from configuration (GHOST_OPERATOR_NUMBER) and is never written in code.
//
// Honest limits, said on the page and tested here:
// - carrier codes vary, and only the AT&T pair is given as a known code;
// - the wizard cannot see the owner's phone, so it cannot check that
//   forwarding, Silence Unknown Callers or the saved contact are really set.

import { normalizeNumber } from './lists.js';

export interface SetupCode {
  readonly label: string;
  readonly value: string;
}

export interface SetupStep {
  readonly id: 'contact' | 'silence' | 'forward' | 'test' | 'undo';
  readonly title: string;
  readonly body: readonly string[];
  readonly codes: readonly SetupCode[];
}

export interface SetupGuide {
  readonly configured: boolean;
  // E.164 form of the configured number, when there is one.
  readonly number?: string;
  // Readable form, for example (404) 555-0199, or the E.164 form for other countries.
  readonly display?: string;
  readonly steps: readonly SetupStep[];
  readonly caveats: readonly string[];
}

export const CARRIER_CAVEATS: readonly string[] = [
  'Forwarding codes vary by carrier. The code shown is the one AT&T uses. If you are on another carrier, ask it for "conditional call forwarding when unanswered" (some call it no-answer forwarding), or look in your carrier\'s app.',
  'This wizard cannot check your phone. It cannot see whether forwarding is on, whether Silence Unknown Callers is on, or whether the contact is saved. Use the test call step to find out.',
  'No screen stops 100% of scams. Contacts ring normally. Every unknown caller is screened before the phone rings.',
];

// Digits to dial inside the code. US numbers are dialed as 10 digits, other
// numbers with their country code and no plus sign.
export function dialDigits(e164: string): string {
  const digits = e164.slice(1);
  return e164.startsWith('+1') && digits.length === 11 ? digits.slice(1) : digits;
}

export function displayNumber(e164: string): string {
  if (e164.startsWith('+1') && e164.length === 12) {
    const d = e164.slice(2);
    return '(' + d.slice(0, 3) + ') ' + d.slice(3, 6) + '-' + d.slice(6);
  }
  return e164;
}

export function forwardingCode(e164: string): string {
  return '*61*' + dialDigits(e164) + '#';
}

export const UNDO_CODE = '#61#';

export function buildSetupGuide(rawNumber: string | undefined): SetupGuide {
  const number = rawNumber === undefined ? null : normalizeNumber(rawNumber);
  if (number === null) {
    return {
      configured: false,
      steps: [
        {
          id: 'contact',
          title: 'Ghost Operator number not set',
          body: [
            'This server has no valid Ghost Operator number yet, so the number and the forwarding code cannot be shown. Set GHOST_OPERATOR_NUMBER on the server (for example +14045550199), restart it and reload this page.',
          ],
          codes: [],
        },
      ],
      caveats: CARRIER_CAVEATS,
    };
  }
  const shown = displayNumber(number);
  const steps: SetupStep[] = [
    {
      id: 'contact',
      title: 'Step 1: Save Ghost Operator as a contact',
      body: [
        'Save ' + shown + ' in your phone as "Ghost Operator".',
        'When you tap Connect, Ghost Operator calls you from this number. A saved contact rings through even with Silence Unknown Callers on, so you will not miss it.',
      ],
      codes: [{ label: 'Ghost Operator number', value: number }],
    },
    {
      id: 'silence',
      title: 'Step 2: Silence unknown callers',
      body: [
        'iPhone: Settings, then Phone, then Silence Unknown Callers, then turn it on.',
        'Android: turn on Do Not Disturb and allow calls from contacts only. The menu names differ by phone maker.',
        'Contacts still ring normally. Unknown callers go unanswered, and your carrier then passes them to Ghost Operator in step 3.',
      ],
      codes: [],
    },
    {
      id: 'forward',
      title: 'Step 3: Forward unanswered calls to Ghost Operator',
      body: [
        'On the phone you want to protect, open the keypad, dial this code and press call. Wait for the confirmation tone or message.',
        'From now on, a call you do not answer goes to Ghost Operator instead of carrier voicemail.',
      ],
      codes: [{ label: 'Forward unanswered calls (AT&T)', value: forwardingCode(number) }],
    },
    {
      id: 'test',
      title: 'Step 4: Test call',
      body: [
        'Use a second phone whose number is not saved in your contacts (a friend\'s phone works). Call your number and let it ring without answering.',
        'If forwarding works, you hear: "This call is screened by an automated assistant and may be recorded." followed by "Thanks for calling. May I have your name, or your access code?"',
        'If you hear your carrier voicemail instead, forwarding is not on. Dial the code in step 3 again, or ask your carrier.',
        'Calling your own number from the same phone does not test this.',
        'The wizard cannot hear the call. The checkbox below is your own note, kept in this browser only.',
      ],
      codes: [],
    },
    {
      id: 'undo',
      title: 'To turn it off',
      body: [
        'Dial this code and press call. Unanswered calls then go to your carrier voicemail again.',
        'You can also turn Silence Unknown Callers back off in your phone settings.',
      ],
      codes: [{ label: 'Stop forwarding unanswered calls (AT&T)', value: UNDO_CODE }],
    },
  ];
  return { configured: true, number, display: shown, steps, caveats: CARRIER_CAVEATS };
}
