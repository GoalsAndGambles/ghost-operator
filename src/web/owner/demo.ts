// Judge demo desk, browser side. In demo mode every dashboard request goes to /api/demo/...,
// carries a random per-tab session id, and never carries the owner key. The session id lives in
// sessionStorage, so it is private to this tab and gone when the tab closes.

const SESSION_KEY = 'ghost-demo-session';
export const DEMO_HREF = '/owner.html?demo=1';
export const DEMO_LABEL = 'Try the owner desk with demo data';
export const DEMO_NOTICE = 'Demo data: fictional numbers, nothing is saved.';
export const DEMO_DETAIL =
  'Every number here is made up. Your changes stay in a temporary sandbox for this browser tab, are never mixed with a real owner desk, and are thrown away after 30 minutes without use. Nothing is texted, called or looked up.';

let demo = false;

export function setDemo(on: boolean): void {
  demo = on;
}

export function inDemo(): boolean {
  return demo;
}

export function isDemoUrl(search: string): boolean {
  return new URLSearchParams(search).get('demo') === '1';
}

export function demoSessionId(): string {
  const have = sessionStorage.getItem(SESSION_KEY);
  if (have !== null && /^[a-f0-9]{32}$/.test(have)) return have;
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  const id = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  sessionStorage.setItem(SESSION_KEY, id);
  return id;
}

// /api/owner/x becomes /api/demo/owner/x, and /exchange/x becomes /api/demo/exchange/x.
export function demoPath(path: string): string {
  if (path.startsWith('/api/owner/')) return '/api/demo/owner/' + path.slice('/api/owner/'.length);
  if (path.startsWith('/exchange/')) return '/api/demo/exchange/' + path.slice('/exchange/'.length);
  return path;
}

// The one place the owner pages call the owner API. In demo mode the owner key is never sent.
export function ownerFetch(path: string, init: { method?: string; headers?: Record<string, string>; body?: BodyInit }, key: string): Promise<Response> {
  // The browser's own time zone, so "today" on the desk is the owner's day (Requirement 37.16). Minutes east of UTC.
  const tz = String(-new Date().getTimezoneOffset());
  if (demo) return fetch(demoPath(path), { ...init, headers: { ...init.headers, 'x-demo-session': demoSessionId(), 'x-tz-offset': tz } });
  return fetch(path, { ...init, headers: { ...init.headers, 'x-owner-key': key, 'x-tz-offset': tz } });
}