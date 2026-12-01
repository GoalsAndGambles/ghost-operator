// High-confidence scam rule (task 12.1, Requirements 13.1 and 13.2). Pure.
//
// Decoy mode may start only when this says yes. The input is the same Signals
// the rules use, so a model flag has no way in (grounding rule 9). An
// allow-listed number or a valid access code is never a scam, and an uncertain
// caller always gets the screening interview instead.
//
// Confident means one of:
//  - block-list or watch-list match plus a pressure tactic;
//  - failed caller ID plus FTC complaints at the block threshold plus a pressure tactic;
//  - network flag plus a pressure tactic (isNetworkHighConfidence, Requirement 16.2).

import { defaultRules, isNetworkHighConfidence } from './rules.js';
import type { Rules, Signals } from './types.js';

export type ScamBasis = 'list_pressure' | 'failed_id_ftc_pressure' | 'network_pressure';

export type ScamAssessment =
  | { readonly highConfidence: false; readonly why: string }
  | { readonly highConfidence: true; readonly basis: ScamBasis; readonly why: string };

export function assessScam(signals: Signals, decoyOn: boolean, rules: Rules = defaultRules): ScamAssessment {
  if (!decoyOn) return { highConfidence: false, why: 'Decoy mode is off.' };
  if (signals.listMatch === 'allow') return { highConfidence: false, why: 'The number is on your allow list.' };
  if (signals.accessCode?.valid === true) return { highConfidence: false, why: 'A valid access code was given.' };
  const pressure = signals.stated?.pressure ?? [];
  if (pressure.length === 0) return { highConfidence: false, why: 'No pressure tactic was heard during screening, so the caller might be real.' };

  const said = 'a pressure tactic (' + pressure.join(', ') + ')';
  if (signals.listMatch === 'block') {
    return { highConfidence: true, basis: 'list_pressure', why: 'The number is on your block list and the caller used ' + said + '.' };
  }
  if (signals.watchList !== undefined) {
    return { highConfidence: true, basis: 'list_pressure', why: 'The number is on the Scam Watch watch list and the caller used ' + said + '.' };
  }
  if (signals.stir === 'failed' && signals.ftc !== undefined && signals.ftc.count >= rules.ftcBlockThreshold) {
    return {
      highConfidence: true,
      basis: 'failed_id_ftc_pressure',
      why:
        'Caller ID failed verification, there are ' + signals.ftc.count +
        ' unverified consumer reports, and the caller used ' + said + '.',
    };
  }
  if (isNetworkHighConfidence(signals, true)) {
    return { highConfidence: true, basis: 'network_pressure', why: 'Other Ghost Operator users reported the number and the caller used ' + said + '.' };
  }
  return { highConfidence: false, why: 'Not enough signals to be sure, so the caller gets the normal screening.' };
}

export function isHighConfidenceScam(signals: Signals, decoyOn: boolean, rules: Rules = defaultRules): boolean {
  return assessScam(signals, decoyOn, rules).highConfidence;
}
