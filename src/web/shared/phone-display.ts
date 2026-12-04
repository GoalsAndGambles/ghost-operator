// Display pass (Requirement 45.13): any raw +1 number left in the visible text of a page is shown as (404) 555-0155 in a
// nowrap span that keeps the raw number in data-e164. Text nodes only. Attributes, inputs, textareas, scripts and code are never touched,
// so links, API calls, stored data and copied report text keep the E.164 form.
import { formatPhone } from './phone.js';

const RAW = /\+1\d{10}(?!\d)/g;
const SKIP = new Set(['INPUT', 'TEXTAREA', 'SELECT', 'OPTION', 'SCRIPT', 'STYLE', 'CODE', 'PRE']);

// An editable region is the owner's own text: never rewrite it (Requirement 46.1). jsdom has no isContentEditable, so the attribute is read too.
function inEditable(el: Element): boolean {
  if ((el as HTMLElement).isContentEditable === true) return true;
  const host = el.closest('[contenteditable]');
  return host !== null && host.getAttribute('contenteditable')?.toLowerCase() !== 'false';
}

function wrap(node: Text): void {
  const value = node.nodeValue ?? '';
  if (!value.includes('+1')) return;
  const parent = node.parentElement;
  if (parent === null || SKIP.has(parent.tagName) || parent.classList.contains('phone-num') || inEditable(parent)) return;
  RAW.lastIndex = 0;
  if (!RAW.test(value)) return;
  RAW.lastIndex = 0;
  const frag = document.createDocumentFragment();
  let last = 0;
  for (const m of value.matchAll(RAW)) {
    const at = m.index ?? 0;
    if (at > last) frag.append(value.slice(last, at));
    const span = document.createElement('span');
    span.className = 'phone-num';
    span.dataset['e164'] = m[0];
    span.textContent = formatPhone(m[0]);
    frag.append(span);
    last = at + m[0].length;
  }
  if (last < value.length) frag.append(value.slice(last));
  node.replaceWith(frag);
}

function walk(root: Node): void {
  if (root.nodeType === Node.TEXT_NODE) return wrap(root as Text);
  if (root.nodeType !== Node.ELEMENT_NODE) return;
  if (SKIP.has((root as Element).tagName)) return;
  const nodes: Text[] = [];
  const it = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = it.nextNode(); n !== null; n = it.nextNode()) nodes.push(n as Text);
  nodes.forEach(wrap);
}

let started = false;

export function startPhoneDisplay(): void {
  if (started) return;
  started = true;
  walk(document.body);
  new MutationObserver((records) => {
    for (const r of records) {
      r.addedNodes.forEach(walk);
      if (r.type === 'characterData') walk(r.target);
    }
  }).observe(document.body, { childList: true, subtree: true, characterData: true });
}

startPhoneDisplay();
