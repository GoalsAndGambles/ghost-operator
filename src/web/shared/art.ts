// Art made in code: a ghostly operator with a headset, and a patch cord. No
// third-party images, logos or characters.

export const operatorSvg =
  '<svg class="operator" viewBox="0 0 64 64" role="img" aria-label="Ghostly switchboard operator wearing a headset">' +
  '<path d="M12 60V30C12 16 21 6 32 6s20 10 20 24v30l-6-5-7 5-7-5-7 5-7-5z" fill="#cfe9d8" opacity="0.85"/>' +
  '<circle cx="25" cy="30" r="3" fill="#080c09"/><circle cx="39" cy="30" r="3" fill="#080c09"/>' +
  '<ellipse cx="32" cy="41" rx="4" ry="3" fill="#080c09"/>' +
  '<path d="M10 32C10 12 22 4 32 4s22 8 22 28" fill="none" stroke="#d1a94e" stroke-width="3"/>' +
  '<rect x="6" y="28" width="8" height="12" rx="3" fill="#d1a94e"/><rect x="50" y="28" width="8" height="12" rx="3" fill="#d1a94e"/>' +
  '<path d="M54 38c0 10-6 12-14 12" fill="none" stroke="#d1a94e" stroke-width="2.5"/>' +
  '</svg>';

// A cloth patch cord from the caller's jack (left) to the owner's jack (right).
// Shown when Connect is pressed. It carries a text caption for screen readers.
export const cordSvg =
  '<svg class="cord" viewBox="0 0 300 40" role="img" aria-label="Patch cord plugged from the caller jack into your jack">' +
  '<circle cx="14" cy="20" r="9" fill="#111a14" stroke="#d1a94e" stroke-width="3"/>' +
  '<circle cx="286" cy="20" r="9" fill="#111a14" stroke="#d1a94e" stroke-width="3"/>' +
  '<path d="M23 20C80 44 220 44 277 20"/>' +
  '</svg>';

// Shown when Block pulls the cord: an empty jack, the lamp is dark.
export const pulledCordSvg =
  '<svg class="cord" viewBox="0 0 300 40" role="img" aria-label="Patch cord pulled out, caller jack is empty">' +
  '<circle cx="14" cy="20" r="9" fill="#111a14" stroke="#8a6d2b" stroke-width="3"/>' +
  '<circle cx="286" cy="20" r="9" fill="#111a14" stroke="#8a6d2b" stroke-width="3"/>' +
  '</svg>';

export function masthead(subtitle: string): string {
  return (
    '<header class="masthead">' + operatorSvg +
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
