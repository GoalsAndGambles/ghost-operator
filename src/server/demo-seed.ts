// Fictional starting data for the judge demo desk. Every number is a made-up 555 number.
// The calls are the simulator's scripted callers, run through the real engine, then given a
// decision, so the log, report drafts and callback list look like a week of real use.
// Nothing here reads the real owner store, and nothing is saved anywhere.

import { randomBytes } from 'node:crypto';
import { addAccessCode, addToList } from '../owner/lists.js';
import { decideCall, emptyOwnerState, type OwnerState } from '../owner/state.js';
import { noteWrongEntry, notePause } from '../owner/code-events.js';
import { ingestText } from '../owner/texts.js';
import { NO_REPLIES } from '../owner/sms-reply.js';
import type { CallRecord, OwnerAction, DecisionSource } from '../owner/calls.js';
import { SIM_SCENARIOS } from './sim-scenarios.js';
import { runSimCall } from './simulator.js';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

// What the owner (or the rules, or the caller) chose for each scripted caller, when the call
// was not already decided right away by the rules.
const CHOICES: Readonly<Record<string, { readonly action: OwnerAction; readonly source: DecisionSource }>> = {
  'no-code': { action: 'connect', source: 'owner' },
  'real-sounding': { action: 'callback', source: 'owner' },
  'soft-scam': { action: 'voicemail', source: 'timeout' },
  'hard-scam': { action: 'block', source: 'owner' },
  'voice-clone': { action: 'voicemail', source: 'timeout' },
};

const DEMO_PLACES: readonly { readonly city: string; readonly state: string }[] = [
  { city: 'Atlanta', state: 'GA' },
  { city: 'Forney', state: 'TX' },
  { city: '', state: '' },
  { city: 'Dallas', state: 'TX' },
];

export const DEMO_ALLOW_NUMBER = '+14045550111';
export const DEMO_BLOCK_NUMBER = '+14045550155';
// A reserved name (RFC 2606), so it can never be a real site. The demo approves it, and tests point it nowhere.
export const DEMO_APPROVED_DOMAIN = 'demo-clinic.example';

export function seedDemoState(now: number): OwnerState {
  let state: OwnerState = emptyOwnerState;
  // The access code the simulated leaked-code caller used, so the Revoke button works in the sandbox.
  let leakedCodeId: string | undefined;
  const calls = SIM_SCENARIOS.filter((s) => s.kind === 'call' && s.call !== undefined);
  calls.forEach((scenario, i) => {
    if (scenario.call === undefined) return;
    const receivedAt = now - (i + 1) * 47 * MINUTE;
    const sim = runSimCall(scenario.call, receivedAt, 'demo-' + scenario.id).call;
    // The demo calls are stored as ordinary calls, so the real log and report code is what runs.
    // The routes label every card and report draft "simulated".
    // A guard warning in the demo is already answered, so the sandbox needs no live call to act on.
    const guard =
      sim.guard === undefined
        ? undefined
        : { ...sim.guard, hits: sim.guard.hits.map((h) => ({ ...h, response: { kind: 'end' as const, at: receivedAt + 60_000 } })) };
    // Fictional city and state, so the desk can list where numbers were issued. One call has none, which shows the unknown row.
    const place = DEMO_PLACES[i % DEMO_PLACES.length];
    const baseInfo = sim.telephony ?? { to: '+14045550199', callSid: 'CAdemo' + String(i).padStart(4, '0') };
    const telephony = place === undefined || place.city === '' ? sim.telephony : { ...baseInfo, fromCity: place.city, fromState: place.state };
    const call: CallRecord = { ...sim, simulated: false, receivedAt, holdStartedAt: receivedAt, ...(guard !== undefined ? { guard } : {}), ...(telephony === undefined ? {} : { telephony }) };
    state = { ...state, calls: { ...state.calls, [call.id]: call } };
    if (scenario.id === 'leaked-code') leakedCodeId = call.signals.accessCode?.id;
    const choice = CHOICES[scenario.id];
    if (call.status === 'on_hold' && choice !== undefined) {
      const r = decideCall(state, call.id, choice.action, receivedAt + 20_000, choice.source);
      if (r.ok) state = r.state;
    }
  });
  const allow = addToList(state, 'allow', DEMO_ALLOW_NUMBER);
  if (allow.ok) state = allow.state;
  const block = addToList(state, 'block', DEMO_BLOCK_NUMBER);
  if (block.ok) state = block.state;
  // The value is random and never shown: a code is shown once, when it is made.
  const code = addAccessCode(state, { name: 'Neighbors (demo)', value: 'n' + randomBytes(5).toString('hex'), expiresAt: now + 7 * DAY }, now, 'demo-code-1');
  if (code.ok) state = code.state;
  if (leakedCodeId !== undefined) {
    const family = addAccessCode(state, { name: 'Family (demo)', value: 'f' + randomBytes(5).toString('hex'), expiresAt: now + 7 * DAY }, now, leakedCodeId);
    if (family.ok) state = family.state;
  }
  // The link guard (Requirement 29): one site is already approved in the sandbox, so the straight through scenario has
  // something to go to, and a few checks give the monthly report real counts. Fictional, and the sandbox only.
  state = {
    ...state,
    approvedSites: [{ domain: DEMO_APPROVED_DOMAIN, at: now - 3 * DAY }],
    linkChecks: [
      { domain: DEMO_APPROVED_DOMAIN, verdict: 'safe', kinds: [], at: now - 3 * DAY },
      { domain: 'fedex-redelivery.top', verdict: 'scam', kinds: ['lookalike', 'tld'], at: now - 2 * DAY },
      { domain: 'bit.ly', verdict: 'unsure', kinds: ['shortener'], at: now - DAY },
    ],
  };
  // Fictional code events and two fictional texts, so the desk numbers are not all empty in the sandbox (Requirement 37.16).
  state = notePause(noteWrongEntry(noteWrongEntry(state, now - 3 * 60 * MINUTE), now - 2 * DAY), now - 2 * DAY, 60 * MINUTE);
  for (const [i, body] of ['USPS: your package is held. Pay a fee within 24 hours: https://bit.ly/3xYz-redeliver', 'Your bank account is locked. Verify your details now to avoid closure.'].entries()) {
    state = ingestText(state, { id: 'SMdemo' + String(i + 1).padStart(6, '0'), from: '+1404555019' + String(i), body, now: now - (i + 1) * 5 * 60 * MINUTE }, { replyConfig: NO_REPLIES }).state;
  }
  return state;
}
