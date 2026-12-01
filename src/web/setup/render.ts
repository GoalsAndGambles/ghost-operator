// Pure HTML for the setup wizard. Every dynamic value is escaped.

import { escapeHtml } from '../owner/render.js';
import type { SetupGuide, SetupStep } from '../../owner/setup.js';

export function renderStep(step: SetupStep): string {
  return (
    '<section class="panel" id="step-' + escapeHtml(step.id) + '"><h2>' + escapeHtml(step.title) + '</h2>' +
    step.body.map((p) => '<p>' + escapeHtml(p) + '</p>').join('') +
    step.codes
      .map(
        (c) =>
          '<p class="note">' + escapeHtml(c.label) + '</p><p><code class="big-code">' + escapeHtml(c.value) + '</code> ' +
          '<button type="button" class="small" data-copy="' + escapeHtml(c.value) + '">Copy</button></p>',
      )
      .join('') +
    (step.id === 'test'
      ? '<p><label class="check"><input id="test-heard" type="checkbox"> I called from another phone and heard Ghost Operator answer (my own check, kept in this browser only)</label></p>'
      : '') +
    '</section>'
  );
}

export function renderGuide(guide: SetupGuide): string {
  return (
    '<section class="panel" aria-label="Before you start"><h2>Before you start</h2><ul>' +
    guide.caveats.map((c) => '<li>' + escapeHtml(c) + '</li>').join('') +
    '</ul></section>' +
    guide.steps.map(renderStep).join('')
  );
}
