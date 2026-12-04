// Times on the owner desk, shown in the owner's own time (Requirement 38.10). The offset is the one the server used to find
// the owner's day (DeskView.tzOffsetMinutes, minutes east of UTC), so a time and the day it belongs to never disagree.

export function whenLocal(ms: number, offsetMinutes: number): string {
  return new Date(ms + offsetMinutes * 60_000).toISOString().replace('T', ' ').slice(0, 16);
}

// Without an offset (older callers and tests) the time is UTC and says so.
export function whenOwner(ms: number, offsetMinutes: number | undefined): string {
  return offsetMinutes === undefined ? whenLocal(ms, 0) + ' UTC' : whenLocal(ms, offsetMinutes);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;
const DAY_MS = 86_400_000;

// A plain time for a list (Requirement 45.6): "Today 3:24 AM", "Yesterday 11:09 PM", or "Nov 30, 10:24 PM". Never a raw timestamp.
// The day is the owner's own day (offsetMinutes east of UTC). Without an offset the time is UTC and says so.
export function relativeWhen(ms: number, offsetMinutes: number | undefined, nowMs: number): string {
  const off = (offsetMinutes ?? 0) * 60_000;
  const d = new Date(ms + off);
  const h = d.getUTCHours();
  const clock = (h % 12 === 0 ? 12 : h % 12) + ':' + String(d.getUTCMinutes()).padStart(2, '0') + ' ' + (h < 12 ? 'AM' : 'PM');
  const dayOf = (t: number): number => Math.floor((t + off) / DAY_MS);
  const diff = dayOf(nowMs) - dayOf(ms);
  const suffix = offsetMinutes === undefined ? ' UTC' : '';
  if (diff === 0) return 'Today ' + clock + suffix;
  if (diff === 1) return 'Yesterday ' + clock + suffix;
  return MONTHS[d.getUTCMonth()] + ' ' + d.getUTCDate() + ', ' + clock + suffix;
}
