// Art made in code: a friendly ghost operator with a headset, and a patch cord. No
// third-party images, logos or characters.
import { ghost } from './icons.js';

// The same friendly ghost as the owner desk mascot (Requirement 38.3), so every page shows one character.
export const operatorSvg = ghost('operator').replace(' aria-hidden="true" focusable="false"', ' role="img" aria-label="Friendly ghost operator wearing a headset"');
// A cloth patch cord from the caller's jack (left) to the owner's jack (right).
// Shown when Connect is pressed. It carries a text caption for screen readers.
export const cordSvg =
  '<svg class="cord" viewBox="0 0 300 40" role="img" aria-label="Patch cord plugged from the caller jack into your jack">' +
  '<circle cx="14" cy="20" r="9" fill="#ffffff" stroke="#1e3a8a" stroke-width="3"/>' +
  '<circle cx="286" cy="20" r="9" fill="#ffffff" stroke="#1e3a8a" stroke-width="3"/>' +
  '<path d="M23 20C80 44 220 44 277 20"/>' +
  '</svg>';

// Shown when Block pulls the cord: an empty jack, the lamp is dark.
export const pulledCordSvg =
  '<svg class="cord" viewBox="0 0 300 40" role="img" aria-label="Patch cord pulled out, caller jack is empty">' +
  '<circle cx="14" cy="20" r="9" fill="#ffffff" stroke="#5b6b8c" stroke-width="3"/>' +
  '<circle cx="286" cy="20" r="9" fill="#ffffff" stroke="#5b6b8c" stroke-width="3"/>' +
  '</svg>';

export function masthead(subtitle: string, light = false): string {
  return (
    '<header class="masthead' + (light ? ' masthead-light' : '') + '">' + operatorSvg +
    '<div><h1>Ghost Operator</h1><p>' + subtitle + '</p></div></header>'
  );
}

// The ghost with a line to say. The art is decorative (the words carry the meaning).
// The line is plain text from this code, never from a caller. Escape anything dynamic first.
export function ghostGuide(line: string): string {
  const small = operatorSvg.replace(/ role="img" aria-label="[^"]*"/, ' aria-hidden="true" focusable="false"').replace('class="operator"', 'class="operator ghost-float"');
  return '<div class="guide">' + small + '<p class="guide-line"><span class="visually-hidden">The ghost operator says: </span>' + line + '</p></div>';
}

// The ghost as a plain decorative icon (the words next to it carry the meaning).
export const ghostIcon = operatorSvg.replace(/ role="img" aria-label="[^"]*"/, ' aria-hidden="true" focusable="false"');

// A lamp with a text label beside it, so the state is never shown by color alone.
export function lampLabel(stateClass: string, label: string): string {
  return '<span class="lamp ' + stateClass + '" aria-hidden="true"></span><span class="lamp-text">' + label + '</span>';
}
