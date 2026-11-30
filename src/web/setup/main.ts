// Setup wizard page. It shows the forwarding and undo codes for the configured
// Ghost Operator number. It cannot see the phone, so it never claims forwarding
// is on; the test step is the owner's own check.
import '../shared/switchboard.css';
import { masthead } from '../shared/art.js';
import { escapeHtml } from '../owner/render.js';
import type { SetupGuide } from '../../owner/setup.js';
import { renderGuide } from './render.js';

const root = document.getElementById('setup-app');
const TESTED_KEY = 'ghost-setup-test-heard';

async function init(): Promise<void> {
  if (!root) return;
  root.innerHTML = masthead('Setup: connect your real number') + '<div id="guide" aria-live="polite"></div>' +
    '<footer class="small-links"><a href="/privacy.html">Privacy</a></footer>';
  const host = document.getElementById('guide') as HTMLElement;
  try {
    const res = await fetch('/api/setup/guide');
    const data = (await res.json()) as { ok: boolean; guide?: SetupGuide };
    if (!data.ok || data.guide === undefined) throw new Error('bad response');
    host.innerHTML = renderGuide(data.guide);
  } catch {
    host.innerHTML = '<p class="error" role="alert">' + escapeHtml('Could not load the setup guide. Start the server with npm run dev:server, then reload.') + '</p>';
    return;
  }
  host.querySelectorAll<HTMLButtonElement>('[data-copy]').forEach((b) =>
    b.addEventListener('click', () => {
      void navigator.clipboard?.writeText(b.dataset['copy'] ?? '').then(() => (b.textContent = 'Copied'), () => (b.textContent = 'Copy failed'));
    }),
  );
  const box = host.querySelector<HTMLInputElement>('#test-heard');
  if (box) {
    box.checked = localStorage.getItem(TESTED_KEY) === '1';
    box.addEventListener('change', () => localStorage.setItem(TESTED_KEY, box.checked ? '1' : '0'));
  }
}

void init();
