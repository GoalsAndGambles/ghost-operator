// Icons for the owner desk and the other pages, drawn here as inline SVG. No image files, no library. Every icon is
// decorative: the words next to it carry the meaning, so each is hidden from screen readers (Requirement 38.2).
//
// `icon(name)` is a plain outline symbol that takes the text color (used in the bottom bar and the menus).
// `badge(name)` is a white symbol on a colored rounded square. All badges have one size and one shape; only the tint changes.
// White on each tint reaches 4.5:1 (tests/web/desk-polish.test.ts). src/web/shared/theme.css holds the same tints.

export type IconName = 'home' | 'calls' | 'family' | 'profile' | 'blocked' | 'key' | 'check' | 'practice' | 'help' | 'verdict' | 'where' | 'decisions' | 'links' | 'texts' | 'wrong' | 'pause' | 'voicemail' | 'ring' | 'scam' | 'protect' | 'confuse' | 'report';

// The tint behind each badge. Chosen so white reaches 4.5:1 on it.
export const BADGE_TINTS: Readonly<Record<IconName, string>> = {
  home: '#1d4ed8',
  calls: '#1d4ed8',
  family: '#0f766e',
  profile: '#475569',
  blocked: '#475569',
  key: '#92600a',
  check: '#15803d',
  practice: '#6d28d9',
  help: '#b4402f',
  verdict: '#6d28d9',
  where: '#0f766e',
  decisions: '#1d4ed8',
  links: '#15803d',
  texts: '#0f766e',
  wrong: '#92600a',
  pause: '#92600a',
  voicemail: '#475569',
  ring: '#1d4ed8',
  scam: '#b4402f',
  protect: '#15803d',
  confuse: '#6d28d9',
  report: '#1d4ed8',
};

const OPEN = '<svg class="icon" viewBox="0 0 48 48" width="48" height="48" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">';

const PATHS: Readonly<Record<IconName, string>> = {
  // A telephone handset.
  calls: '<path d="M13 8h8l3 10-5 3a24 24 0 0 0 9 9l3-5 10 3v8a4 4 0 0 1-4 4C22 40 8 26 9 12a4 4 0 0 1 4-4z"/>',
  // Two people and a tick.
  family: '<circle cx="16" cy="15" r="6"/><circle cx="33" cy="17" r="5"/><path d="M4 38c0-8 5-13 12-13s11 4 12 10M32 36l4 4 8-9"/>',
  // A circle with a slash.
  blocked: '<circle cx="24" cy="24" r="16"/><path d="M13 35L35 13"/>',
  // A key.
  key: '<circle cx="15" cy="24" r="8"/><path d="M23 24h20M36 24v7M42 24v5"/>',
  // A shield with a magnifier.
  check: '<path d="M22 5l15 5v11c0 9-6 15-15 19C13 36 7 30 7 21V10z"/><circle cx="29" cy="30" r="7"/><path d="M34 35l8 8"/>',
  // A graduation cap.
  practice: '<path d="M3 18L24 9l21 9-21 9z"/><path d="M12 23v9c0 3 6 6 12 6s12-3 12-6v-9M45 18v12"/>',
  // A life ring.
  help: '<circle cx="24" cy="24" r="17"/><circle cx="24" cy="24" r="7"/><path d="M12 12l7 7M36 12l-7 7M12 36l7-7M36 36l-7-7"/>',
  // A house.
  home: '<path d="M6 23L24 7l18 16M11 20v21h26V20M20 41V29h8v12"/>',
  // One person.
  profile: '<circle cx="24" cy="15" r="8"/><path d="M8 43c0-9 7-14 16-14s16 5 16 14"/>',
  // A ring split in three.
  verdict: '<circle cx="24" cy="24" r="15"/><path d="M24 9v15l11 11"/>',
  // A map pin.
  where: '<path d="M24 43C14 31 10 25 10 19a14 14 0 0 1 28 0c0 6-4 12-14 24z"/><circle cx="24" cy="19" r="5"/>',
  // A clock.
  decisions: '<circle cx="24" cy="24" r="16"/><path d="M24 14v10l7 5"/>',
  // A chain link.
  links: '<path d="M20 28a8 8 0 0 0 11 0l7-7a8 8 0 0 0-11-11l-3 3"/><path d="M28 20a8 8 0 0 0-11 0l-7 7a8 8 0 0 0 11 11l3-3"/>',
  // A speech bubble.
  texts: '<path d="M8 10h32a2 2 0 0 1 2 2v20a2 2 0 0 1-2 2H22l-9 8v-8H8a2 2 0 0 1-2-2V12a2 2 0 0 1 2-2z"/>',
  // A keypad.
  wrong: '<circle cx="12" cy="12" r="3"/><circle cx="24" cy="12" r="3"/><circle cx="36" cy="12" r="3"/><circle cx="12" cy="24" r="3"/><circle cx="24" cy="24" r="3"/><circle cx="36" cy="24" r="3"/><circle cx="24" cy="36" r="3"/>',
  // A pause mark in a circle.
  pause: '<circle cx="24" cy="24" r="16"/><path d="M19 17v14M29 17v14"/>',
  // A tape: voicemail.
  voicemail: '<circle cx="13" cy="24" r="7"/><circle cx="35" cy="24" r="7"/><path d="M13 31h22"/>',
  // A handset with a wave: rang through.
  ring: '<path d="M11 8h7l3 9-4 3a21 21 0 0 0 8 8l3-4 9 3v7a3 3 0 0 1-3 3C19 36 7 24 8 11a3 3 0 0 1 3-3z"/><path d="M30 10a10 10 0 0 1 8 8M30 4a16 16 0 0 1 14 14"/>',
  // A shield with an exclamation mark: scam stopped.
  scam: '<path d="M24 5l16 6v12c0 10-7 17-16 20C15 40 8 33 8 23V11z"/><path d="M24 16v10M24 31v1"/>',
  // A shield with a tick: Protect.
  protect: '<path d="M24 5l16 6v12c0 10-7 17-16 20C15 40 8 33 8 23V11z"/><path d="M16 24l6 6 11-12"/>',
  // Two speech bubbles: Confuse.
  confuse: '<path d="M5 8h24a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H15l-7 6v-6H5a2 2 0 0 1-2-2V10a2 2 0 0 1 2-2z"/><path d="M36 19h6a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2h-2v6l-7-6H22a2 2 0 0 1-2-2v-3"/>',
  // A clipboard with a tick: Report.
  report: '<rect x="10" y="7" width="28" height="34" rx="3"/><path d="M18 7V4h12v3M17 25l5 5 9-10"/>',
};

export function icon(name: IconName): string {
  return OPEN + PATHS[name] + '</svg>';
}

// White symbol on a colored rounded square. The square is a span so the tile text beside it stays the name.
export function badge(name: IconName): string {
  const svg = OPEN.replace('class="icon"', 'class="badge-svg"').replace('stroke="currentColor"', 'stroke="#ffffff"');
  return '<span class="badge badge-' + name + '" aria-hidden="true">' + svg + PATHS[name] + '</svg></span>';
}

// The ghost: a friendly white ghost with a navy and brass telephone headset. Our own drawing. Decorative.
export function ghost(className = 'mascot'): string {
  return (
    '<svg class="' + className + '" viewBox="0 0 120 120" width="120" height="120" aria-hidden="true" focusable="false">' +
    '<path d="M22 104V56C22 31 38 14 60 14s38 17 38 42v48l-9-7-10 7-9-7-10 7-10-7-10 7-10-7z" fill="#ffffff" stroke="#b9c8de" stroke-width="2"/>' +
    '<path d="M16 58C16 26 36 8 60 8s44 18 44 50" fill="none" stroke="#14233f" stroke-width="6" stroke-linecap="round"/>' +
    '<path d="M22 50C25 28 40 15 60 15" fill="none" stroke="#c8a24a" stroke-width="2" stroke-linecap="round"/>' +
    '<rect x="9" y="48" width="15" height="26" rx="7" fill="#14233f" stroke="#c8a24a" stroke-width="3"/>' +
    '<rect x="96" y="48" width="15" height="26" rx="7" fill="#14233f" stroke="#c8a24a" stroke-width="3"/>' +
    '<circle cx="47" cy="54" r="5" fill="#14233f"/><circle cx="73" cy="54" r="5" fill="#14233f"/>' +
    '<path d="M51 66q9 7 18 0" fill="none" stroke="#14233f" stroke-width="3" stroke-linecap="round"/>' +
    '<path d="M108 68c0 14-10 20-28 20" fill="none" stroke="#14233f" stroke-width="4" stroke-linecap="round"/>' +
    '<ellipse cx="76" cy="88" rx="7" ry="5" fill="#14233f" stroke="#c8a24a" stroke-width="2"/>' +
    '</svg>'
  );
}
