// Times on the owner desk, shown in the owner's own time (Requirement 38.10). The offset is the one the server used to find
// the owner's day (DeskView.tzOffsetMinutes, minutes east of UTC), so a time and the day it belongs to never disagree.

export function whenLocal(ms: number, offsetMinutes: number): string {
  return new Date(ms + offsetMinutes * 60_000).toISOString().replace('T', ' ').slice(0, 16);
}

// Without an offset (older callers and tests) the time is UTC and says so.
export function whenOwner(ms: number, offsetMinutes: number | undefined): string {
  return offsetMinutes === undefined ? whenLocal(ms, 0) + ' UTC' : whenLocal(ms, offsetMinutes);
}
