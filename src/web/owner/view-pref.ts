// What the desk remembers on this device: which view, the text size, and the last full view tab. Kept in localStorage.
// When storage is blocked (some private windows) the values live in memory for the page, and nothing throws.

import type { DeskView } from '../../owner/settings.js';

const VIEW_KEY = 'ghost-desk-view';
const SIZE_KEY = 'ghost-desk-size';
const TAB_KEY = 'ghost-desk-tab';

export type TextSize = 'large' | 'xl';

const memory = new Map<string, string>();

function read(key: string): string | undefined {
  try {
    return window.localStorage.getItem(key) ?? memory.get(key);
  } catch {
    return memory.get(key);
  }
}

function write(key: string, value: string): void {
  memory.set(key, value);
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Storage is blocked: the memory copy is used until the page closes.
  }
}

// The device choice wins. Without one the owner's saved setting is used, and without that a new owner gets the simple view
// (Requirement 37.1).
export function chooseView(device: string | undefined, saved: string | undefined): DeskView {
  if (device === 'simple' || device === 'full') return device;
  if (saved === 'simple' || saved === 'full') return saved;
  return 'simple';
}

export function deviceView(): string | undefined {
  return read(VIEW_KEY);
}

export function saveDeviceView(view: DeskView): void {
  write(VIEW_KEY, view);
}

export function deviceTextSize(): TextSize {
  return read(SIZE_KEY) === 'xl' ? 'xl' : 'large';
}

export function saveTextSize(size: TextSize): void {
  write(SIZE_KEY, size);
}

export function deviceTab(): string | undefined {
  return read(TAB_KEY);
}

export function saveDeviceTab(tab: string): void {
  write(TAB_KEY, tab);
}
