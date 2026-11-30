import { SPOOF_HIGH_AT, SPOOF_VOICEMAIL_AT, formatSpoofReason } from './spoof.js';
import type { Decision, NetworkFlag, Risk, Rules, Signals } from './types.js';

export const defaultRules: Rules = { ftcBlockThreshold: 3 };

function riskRank(risk: Risk): number {
  switch (risk) {
    case 'low':
      return 0;
    case 'medium':
      return 1;
    case 'high':
      return 2;
  }
}

function maxRisk(a: Risk, b: Risk): Risk {
  return riskRank(a) >= riskRank(b) ? a : b;
}

// Pure decision engine. Signals in, decision and plain-language reasons out.
// A model summary may only restate these reasons; it can never override them,
// so Requirement 5.8 holds by construction: there is no model input here.
export function decide(signals: Signals, rules: Rules = defaultRules): Decision {
  const reasons: string[] = [];
  let risk: Risk = 'low';

  // 5.6: a watch-list match is a reason and raises risk, never a block on its own.
  if (signals.watchList) {
    reasons.push(
      'The number is on the Scam Watch watch list (' +
        signals.watchList.reason +
        '). This raises the risk level but does not block the call on its own.',
    );
    risk = maxRisk(risk, 'medium');
  }

  // 5.1: an allow-listed number always connects.
  if (signals.listMatch === 'allow') {
    reasons.push('The number is on your allow list, so it connects right away.');
    return { action: 'connect', risk, reasons };
  }

  // 5.2: a block-listed number ends the call.
  if (signals.listMatch === 'block') {
    reasons.push('The number is on your block list, so the call will end.');
    return { action: 'block', risk: maxRisk(risk, 'high'), reasons };
  }

  // 5.9: a valid access code connects, and only the block list can stop it.
  if (signals.accessCode?.valid) {
    reasons.push(
      'An access code (' + signals.accessCode.name + ') was given, so it connects right away.',
    );
    return { action: 'connect', risk, reasons };
  }

  // 18: spoofing signals add reasons and raise risk. They are read only after
  // the allow list, block list and access code above, so those always win.
  // They never create a block (18.3, 18.9 of the design): the strongest effect
  // is the voicemail rule further down.
  const spoof = signals.spoof;
  if (spoof !== undefined && spoof.reasons.length > 0) {
    for (const r of spoof.reasons) reasons.push(formatSpoofReason(r));
    risk = maxRisk(risk, spoof.risk >= SPOOF_HIGH_AT ? 'high' : 'medium');
  }

  // 5.3: failed caller ID plus enough FTC complaints means block.
  if (signals.stir === 'failed' && signals.ftc && signals.ftc.count >= rules.ftcBlockThreshold) {
    reasons.push(
      'Caller ID verification failed and there are ' +
        signals.ftc.count +
        ' unverified consumer reports, so block is recommended.',
    );
    return { action: 'block', risk: 'high', reasons };
  }

  // 5.4: a pressure tactic means block or voicemail, never connect.
  const pressure = signals.stated?.pressure ?? [];
  if (pressure.length > 0) {
    reasons.push(
      'A pressure tactic was matched (' + pressure.join(', ') + '). The call will go to voicemail.',
    );
    return { action: 'voicemail', risk: 'high', reasons };
  }

  // 5.5: an evasive caller with caller ID not A-rated goes to voicemail.
  if (signals.evasive && signals.stir !== 'A') {
    reasons.push(
      'The caller was evasive and caller ID is not A-rated, so voicemail is recommended.',
    );
    return { action: 'voicemail', risk: maxRisk(risk, 'medium'), reasons };
  }

  // 16.1: a network-flagged caller (not allow-listed, no valid code, both
  // handled above) goes to voicemail. 16.3: never a block on this alone.
  if (signals.network?.flagged === true) {
    reasons.push(
      'The number was ' + networkReason(signals.network) + '. The call will go to voicemail.',
    );
    return { action: 'voicemail', risk: maxRisk(risk, 'medium'), reasons };
  }

  // 18: several spoofing signals together send an unknown caller to voicemail.
  // Never block, and never for the neighbor match or a caller ID rating alone
  // (their weights stay below the threshold).
  if (spoof !== undefined && spoof.risk >= SPOOF_VOICEMAIL_AT) {
    reasons.push('Several spoofing signals add up, so the call will go to voicemail. The caller can still leave a message.');
    return { action: 'voicemail', risk: 'high', reasons };
  }

  // 20.3: a bot score that stays high goes to voicemail, never block. Exempt
  // callers (911, relay) carry no score and are never sent here.
  const bot = signals.bot;
  if (bot !== undefined && !bot.exempt && bot.voicemail) {
    reasons.push(
      'The voice bot check score is ' + bot.score + ' of 100 (a score, not a verdict): ' + bot.reasons.join(' ') +
        ' The call will go to voicemail so the caller can still leave a message.',
    );
    return { action: 'voicemail', risk: maxRisk(risk, 'medium'), reasons };
  }

  if (spoof !== undefined && spoof.reasons.length > 0) {
    reasons.push('Spoofing signals add some risk but not enough for voicemail. Holding for your review.');
    return { action: 'hold_for_owner', risk, reasons };
  }

  reasons.push('No strong signals. Holding for your review.');
  return { action: 'hold_for_owner', risk, reasons };
}

function networkReason(network: NetworkFlag): string {
  const base =
    'reported by ' + network.installs + ' other Ghost Operator users in the last 14 days';
  return network.simulated === true ? base + ' (simulated network data)' : base;
}

// Requirement 16.2: a network-flagged caller who also uses a pressure tactic is
// a high-confidence scam when decoy mode is on. An allow-listed number or a
// valid access code is never treated as a scam. Task 12.1 consumes this; it
// only reports the network part and never starts a decoy by itself.
export function isNetworkHighConfidence(signals: Signals, decoyOn: boolean): boolean {
  if (!decoyOn) return false;
  if (signals.listMatch === 'allow') return false;
  if (signals.accessCode?.valid === true) return false;
  if (signals.network?.flagged !== true) return false;
  return (signals.stated?.pressure ?? []).length > 0;
}
