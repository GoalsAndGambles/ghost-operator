// Small icons for the owner desk, drawn here as inline SVG. No image files, no outside art. Every icon is decorative:
// the words next to it carry the meaning, so each is hidden from screen readers.

export type IconName = 'calls' | 'people' | 'key' | 'link' | 'practice' | 'help' | 'home' | 'codes' | 'shield';

const OPEN = '<svg class="icon" viewBox="0 0 48 48" width="48" height="48" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">';

const PATHS: Readonly<Record<IconName, string>> = {
  // A telephone handset.
  calls: '<path d="M13 8h8l3 10-5 3a24 24 0 0 0 9 9l3-5 10 3v8a4 4 0 0 1-4 4C22 40 8 26 9 12a4 4 0 0 1 4-4z"/>',
  // Two people.
  people: '<circle cx="17" cy="16" r="6"/><circle cx="33" cy="18" r="5"/><path d="M5 40c0-8 5-13 12-13s12 5 12 13M29 28c7-2 14 2 14 12"/>',
  // A key.
  key: '<circle cx="15" cy="24" r="8"/><path d="M23 24h20M36 24v7M42 24v5"/>',
  // A chain link.
  link: '<path d="M20 28a8 8 0 0 0 11 0l7-7a8 8 0 0 0-11-11l-3 3"/><path d="M28 20a8 8 0 0 0-11 0l-7 7a8 8 0 0 0 11 11l3-3"/>',
  // A magnifying glass over a warning mark.
  practice: '<circle cx="21" cy="21" r="13"/><path d="M31 31l12 12M21 14v9M21 28v1"/>',
  // A life ring.
  help: '<circle cx="24" cy="24" r="17"/><circle cx="24" cy="24" r="7"/><path d="M12 12l7 7M36 12l-7 7M12 36l7-7M36 36l-7-7"/>',
  // A house.
  home: '<path d="M6 23L24 7l18 16M11 20v21h26V20M20 41V29h8v12"/>',
  // A keypad.
  codes: '<circle cx="12" cy="12" r="3"/><circle cx="24" cy="12" r="3"/><circle cx="36" cy="12" r="3"/><circle cx="12" cy="24" r="3"/><circle cx="24" cy="24" r="3"/><circle cx="36" cy="24" r="3"/><circle cx="24" cy="36" r="3"/>',
  // A shield with a tick.
  shield: '<path d="M24 5l16 6v12c0 10-7 17-16 20C15 40 8 33 8 23V11z"/><path d="M16 24l6 6 11-12"/>',
};

export function icon(name: IconName): string {
  return OPEN + PATHS[name] + '</svg>';
}
