// The link check page (Requirement 29). It asks the server about the token in the address, draws the plain check, and
// opens the link only when the owner taps an open button. The page never loads, previews or resolves the link.
import '../shared/switchboard.css';
import '../shared/call.css';
import './check.css';
import { escapeHtml } from '../owner/render.js';
import { demoSessionId } from '../owner/demo.js';
import { renderCheckPage, type CheckData, type CheckPageView, type CheckStep } from './render.js';

const root = document.getElementById('check-app');
const KEY_NAME = 'ghost-owner-key';

const params = new URLSearchParams(window.location.search);
const token = params.get('t') ?? '';
const demo = params.get('demo') !== null;

function ownerKey(): string {
  try {
    return window.sessionStorage.getItem(KEY_NAME) ?? '';
  } catch {
    return '';
  }
}

// Only a web address the server returned for a token it verified is ever opened.
function openAddress(url: string): void {
  if (/^https?:\/\//i.test(url)) window.location.assign(url);
}

async function load(): Promise<void> {
  if (root === null) return;
  let data: CheckData | undefined;
  let error = 'This link check is not valid.';
  try {
    const q = '/api/link/check?t=' + encodeURIComponent(token) + (demo ? '&demo=' + encodeURIComponent(params.get('demo') ?? '') : '');
    const res = await fetch(q);
    const json = (await res.json()) as { ok?: boolean; check?: CheckData; error?: string };
    if (res.ok && json.check !== undefined) data = json.check;
    else if (json.error !== undefined) error = json.error;
  } catch {
    error = 'The line went quiet. Try again in a moment. We did not open the link.';
  }
  if (data === undefined) {
    root.innerHTML = '<div class="cs cs-size-0 ck"><div class="cs-main"><h1 class="cs-heading" id="cs-heading" tabindex="-1"><span>The ghost could not check this link</span></h1><p role="alert">' +
      escapeHtml(error) + '</p><p>We did not open anything.</p><a class="cs-btn cs-btn-quiet ck-link" href="/">Go to Ghost Operator</a></div></div>';
    document.getElementById('cs-heading')?.focus();
    return;
  }
  show(data, 'check');
}

function show(data: CheckData, step: CheckStep, message?: string): void {
  if (root === null) return;
  const view: CheckPageView = { data, step, demo, signedIn: demo || ownerKey() !== '', size: 0, ...(message !== undefined ? { message } : {}) };
  root.innerHTML = renderCheckPage(view);
  const focusId = step === 'confirm' ? 'ck-confirm-title' : 'cs-heading';
  document.getElementById(focusId)?.focus();
  root.querySelectorAll<HTMLButtonElement>('button[data-ck]').forEach((b) =>
    b.addEventListener('click', () => {
      const act = b.dataset['ck'];
      if (act === 'open') openAddress(data.url);
      else if (act === 'leave') show(data, 'left');
      else if (act === 'still') show(data, 'confirm');
      else if (act === 'back') show(data, 'check');
      else if (act === 'approve') void approve(data, b);
    }),
  );
}

async function approve(data: CheckData, button: HTMLButtonElement): Promise<void> {
  button.disabled = true;
  try {
    const res = await fetch(demo ? '/api/demo/owner/link/approve' : '/api/owner/link/approve', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(demo ? { 'x-demo-session': demoSessionId() } : { 'x-owner-key': ownerKey() }) },
      body: JSON.stringify({ t: token }),
    });
    const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    if (res.ok && json.ok === true) show({ ...data, approved: true }, 'approved');
    else {
      show(data, 'check', json.error ?? 'That did not work.');
    }
  } catch {
    show(data, 'check', 'The line went quiet. Try again in a moment.');
  }
}

void load();
