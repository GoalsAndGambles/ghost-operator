// Scripted callers for the judge simulator. Everything here is simulated: the
// numbers are fictional 555 numbers, the lookups are fixtures, and the demo
// access code is public on purpose (it only works in the simulator).

import type { SimCallInput } from './simulator.js';

export const DEMO_CODE = 'maple1947';
export const DEMO_CODE_NAME = 'Family (demo)';
// A fixed, public, clearly fictional family phrase for the simulator only (Requirement 27.11). Not an owner's phrase.
export const DEMO_PHRASE_QUESTION = 'What was the name of our first dog, in this demo?';
export const DEMO_PHRASE_ANSWER = 'biscuit (demo)';

export interface SimScenario {
  readonly id: string;
  readonly title: string;
  readonly blurb: string;
  readonly kind: 'call' | 'text';
  readonly call?: SimCallInput;
  readonly text?: string;
}

const NONE = { name: '', target: '', reason: '', source: '', callback: '' } as const;

export const SIM_SCENARIOS: readonly SimScenario[] = [
  {
    id: 'valid-code',
    title: 'Caller with a valid access code',
    blurb: 'A family member gives the demo code. Screening is skipped and the call connects at once.',
    kind: 'call',
    call: {
      number: '+14045550111',
      lookups: { available: true, stir: 'A', lineType: 'mobile', carrier: 'Simulated Mobile', callerName: 'Simulated Family', issuedIn: 'Atlanta, GA', ftcCount: 0 },
      answers: NONE,
      codeAttempts: [DEMO_CODE],
      networkFlagged: false,
    },
  },
  {
    id: 'no-code',
    title: 'Caller without a code (three wrong codes)',
    blurb: 'A new customer guesses codes. After three wrong tries code entry stops, but the caller is still screened and never dropped.',
    kind: 'call',
    call: {
      number: '+14045550122',
      lookups: { available: true, stir: 'B', lineType: 'mobile', carrier: 'Simulated Mobile', callerName: 'Simulated Customer', issuedIn: 'Decatur, GA', ftcCount: 0 },
      answers: {
        name: 'Priya Nair',
        target: 'The owner, about the kitchen quote',
        reason: 'I am returning your call about the kitchen remodel estimate you requested last week',
        source: 'It was on your website contact page',
        callback: 'This number is fine',
      },
      codeAttempts: ['1111', '2222', '3333'],
      networkFlagged: false,
    },
  },
  {
    id: 'real-sounding',
    title: 'Real-sounding caller (doctor office)',
    blurb: 'A clinic confirms an appointment. Nothing alarming, so the owner decides while the caller holds.',
    kind: 'call',
    call: {
      number: '+14045550133',
      lookups: { available: true, stir: 'B', lineType: 'landline', carrier: 'Simulated Telecom', callerName: 'SIMULATED FAMILY CLINIC', issuedIn: 'Marietta, GA', ftcCount: 0 },
      answers: {
        name: 'Maria from Peachtree Family Clinic',
        target: 'The owner',
        reason: 'I am calling to confirm your appointment on Thursday at ten',
        source: 'You gave us this number when you booked',
        callback: 'The front desk, any time before five',
      },
      codeAttempts: [],
      networkFlagged: false,
    },
  },
  {
    id: 'soft-scam',
    title: 'Soft scam (charity pitch, no pressure words)',
    blurb: 'No payment demand and no threat. The rules cannot be sure, so they hold it for the owner. This is a known limit: no screen stops every scam.',
    kind: 'call',
    call: {
      number: '+14045550144',
      lookups: { available: true, stir: 'not_available', lineType: 'voip', carrier: 'Simulated VoIP', callerName: 'Veterans Relief Fund', issuedIn: 'Atlanta, GA', ftcCount: 2 },
      answers: {
        name: 'Veterans Relief Fund',
        target: 'The account holder',
        reason: 'We are raising funds for veterans, would you consider a donation today',
        source: 'We got your number from a public donor list',
        callback: 'You can reach our office',
      },
      codeAttempts: [],
      networkFlagged: false,
    },
  },
  {
    id: 'hard-scam',
    title: 'Hard scam (failed caller ID, gift cards, arrest threat)',
    blurb: 'Caller ID fails verification, there are many reports, and the caller demands gift cards. The rules block it.',
    kind: 'call',
    call: {
      number: '+14045550155',
      lookups: { available: true, stir: 'failed', lineType: 'voip', carrier: 'Simulated VoIP', callerName: '', issuedIn: 'Houston, TX', ftcCount: 14 },
      answers: {
        name: 'Officer Davis',
        target: 'The owner',
        reason: 'There is a warrant for your arrest over unpaid taxes and you must pay today with gift cards',
        source: 'Government records',
        callback: 'Do not hang up',
      },
      codeAttempts: [],
      networkFlagged: false,
    },
  },
  {
    id: 'voice-clone',
    title: 'Cloned family voice (no code)',
    blurb: 'Typed words stand in for a cloned grandchild voice. No audio is played or made. The caller asks for money to be sent right away and cannot give the family access code. The code is the defense.',
    kind: 'call',
    call: {
      number: '+17275550166',
      lookups: { available: true, stir: 'B', lineType: 'voip', carrier: 'Simulated VoIP', callerName: '', issuedIn: 'Tampa, FL', ftcCount: 0 },
      answers: {
        name: 'Grandma, it is Tyler. I cannot remember the family code, I am too upset to think',
        target: 'Grandma, please just listen',
        reason: 'It is an emergency. I need money sent right away, by wire or with gift cards. Please do not tell anyone, not Mom, not Dad',
        source: 'You are my grandma, please help me',
        callback: 'Do not call my phone, it is broken. Just send it now',
      },
      codeAttempts: [],
      networkFlagged: false,
    },
  },
  {
    id: 'leaked-code',
    title: 'Cloned voice with a leaked code',
    blurb: 'Simulated, text only, no audio. A scammer has the family access code and a cloned grandson voice, and asks for money and secrecy. The owner has set a family question. The caller cannot answer it twice and goes to voicemail. The code is the first layer and the family phrase is the second.',
    kind: 'call',
    call: {
      number: '+17275550188',
      lookups: { available: true, stir: 'B', lineType: 'voip', carrier: 'Simulated VoIP', callerName: '', issuedIn: 'Tampa, FL', ftcCount: 0 },
      answers: NONE,
      codeAttempts: [DEMO_CODE],
      networkFlagged: false,
      callerWords: 'Grandma, it is Tyler. Please send me money right now, and do not tell Mom or Dad.',
      familyPhrase: true,
      phraseAnswers: ['Rex', 'it was Max'],
    },
  },
  {
    id: 'friendly-then-gift-cards',
    title: 'Friendly at first, then asks for gift cards',
    blurb: 'Simulated. A caller sounds like the bank and passes screening, the owner accepts the call, and a few minutes in the caller asks for gift cards and secrecy. The live call guard warns the owner. It never hangs up for them.',
    kind: 'call',
    call: {
      number: '+14045550177',
      lookups: { available: true, stir: 'B', lineType: 'landline', carrier: 'Simulated Telecom', callerName: '', issuedIn: 'Marietta, GA', ftcCount: 0 },
      answers: {
        name: 'Dan from Cobb Savings branch',
        target: 'The owner',
        reason: 'I am calling to say your new debit card shipped and to check that you got our welcome letter',
        source: 'You opened an account with us last month',
        callback: 'The branch line',
      },
      codeAttempts: [],
      networkFlagged: false,
      liveLines: [
        'Hi again, it is Dan, how are you today?',
        'Good, good. Before we finish I need you to do one small thing for me.',
        'Please go to the store and buy gift cards, then read me the numbers on the back.',
        'Do not tell anyone at the bank, keep this between us.',
      ],
    },
  },
  {
    id: 'text-scam',
    title: 'A scam text',
    blurb: 'A delivery text with a shortened link. The link is read as text, never opened.',
    kind: 'text',
    text: 'USPS: your package is held. Pay a $1.99 redelivery fee within 24 hours or it will be returned: https://bit.ly/3xYz-redeliver',
  },
  {
    id: 'text-lookalike',
    title: 'A lookalike delivery text',
    blurb: 'The link names a delivery company but is not that company. The domain is compared with a list as text. Nothing is opened.',
    kind: 'text',
    text: 'FedEx: your parcel is on hold, confirm your address within 24 hours at https://fedex-redelivery.top/track or call 206-555-0142.',
  },
];
