// A limit on wrong access code entries across ALL callers for the one owner (Requirement 35.1 to 35.4).
//
// The per call limit (3 wrong tries) and the per number limit (3 wrong-code calls in 24 hours) cannot stop a bot
// that calls from many numbers. This limit does: 10 wrong entries in any rolling hour pause code entry for
// everyone for one hour. While paused no code is checked, so a bot learns nothing, and a code holder is screened
// like any other caller. Pure: the state goes in and comes out, nothing is read or written here.

export const GLOBAL_WRONG_CODE_LIMIT = 10;
export const GLOBAL_WRONG_CODE_WINDOW_MS = 60 * 60 * 1000;
export const GLOBAL_CODE_PAUSE_MS = 60 * 60 * 1000;

export interface CodeGuardState {
  // When each wrong entry in the current window happened. Cleared when a pause starts.
  readonly wrongTimes: readonly number[];
  readonly pausedUntil?: number;
}

export const freshCodeGuard: CodeGuardState = { wrongTimes: [] };

export function codeEntryPaused(state: CodeGuardState | undefined, now: number): boolean {
  return state?.pausedUntil !== undefined && now < state.pausedUntil;
}

// Record one wrong entry that was really checked. An entry that arrives during a pause was never checked, so it
// changes nothing and never lengthens the pause. `justTripped` is true only on the entry that starts a pause, so the
// owner is told once for each pause.
export function recordWrongEntry(
  state: CodeGuardState | undefined,
  now: number,
): { readonly guard: CodeGuardState; readonly justTripped: boolean } {
  const current = state ?? freshCodeGuard;
  if (codeEntryPaused(current, now)) return { guard: current, justTripped: false };
  const recent = current.wrongTimes.filter((t) => t > now - GLOBAL_WRONG_CODE_WINDOW_MS);
  const next = [...recent, now];
  if (next.length >= GLOBAL_WRONG_CODE_LIMIT) {
    return { guard: { wrongTimes: [], pausedUntil: now + GLOBAL_CODE_PAUSE_MS }, justTripped: true };
  }
  return { guard: { wrongTimes: next }, justTripped: false };
}
