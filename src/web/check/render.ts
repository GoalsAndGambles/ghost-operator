// Pure HTML for the link check page (Requirement 29). Every dynamic value is escaped and nothing here touches the
// DOM. The address itself is never put in an anchor, an href or the page text: the page only knows the domain, and
// the open buttons act on the address that main.ts holds after the server checked the token.
//
// It follows the call screen rules (call.css): 20 px body text, 32 px headings, 64 px full width buttons, words and
// a shape for every verdict, nothing by color alone.

import { shape } from '../call/render.js';
import { escapeHtml as esc } from '../owner/render.js';
import { verdictShape } from '../shared/labels.js';

export interface CheckData {
  // The address. Used by main.ts to open it after a tap. Never rendered.
  readonly url: string;
  readonly host: string;
  readonly registrable: string;
  readonly rest: string;
  readonly displayHost: string;
  readonly displayRegistrable: string;
  readonly displayRest: string;
  readonly decoded: boolean;
  readonly mixedScript: boolean;
  readonly verdict: 'safe' | 'unsure' | 'scam';
  readonly verdictWords: string;
  readonly flags: readonly string[];
  readonly canApprove: boolean;
  readonly whyNot?: string;
  readonly approved: boolean;
}

export type CheckStep = 'check' | 'confirm' | 'approved' | 'left';

export interface CheckPageView {
  readonly data: CheckData;
  readonly step: CheckStep;
  readonly demo: boolean;
  // The owner key is in this browser (or this is the demo sandbox), so approving can work.
  readonly signedIn: boolean;
  readonly size: 0 | 1 | 2;
  // A plain message from the last tap, for example why approving did not work.
  readonly message?: string;
}

export const LIMIT_NOTE =
  'The ghost can only check links that Ghost Operator shows or sends you, or that you share or paste in. It cannot catch a tap in another app.';

const RISK: Readonly<Record<CheckData['verdict'], string>> = { safe: 'low', unsure: 'medium', scam: 'high' };

function btn(cls: string, attrs: string, label: string): string {
  return '<button type="button" class="cs-btn ' + cls + '" ' + attrs + '>' + esc(label) + '</button>';
}

function domainHtml(d: CheckData): string {
  const encoded = d.decoded
    ? '<p class="ck-note">This name is written with encoded letters. Decoded, it reads <strong>' + esc(d.displayHost) + '</strong>.</p>'
    : '';
  return (
    '<p class="ck-domain" aria-label="The site"><span class="ck-rest">' + esc(d.displayRest) + '</span><strong class="ck-reg">' +
    esc(d.displayRegistrable) + '</strong></p>' + encoded
  );
}

function verdictHtml(d: CheckData): string {
  const risk = RISK[d.verdict];
  return (
    '<p class="cs-verdict cs-verdict-' + risk + '">' + shape(verdictShape(risk)) + '<span class="cs-verdict-word">' + esc(d.verdictWords) + '</span></p>'
  );
}

function flagsHtml(d: CheckData): string {
  if (d.flags.length === 0) return '<p class="cs-why">We found no warning signs. That does not mean the site is safe.</p>';
  return '<ul class="cs-flags" aria-label="Warning signs">' + d.flags.map((f) => '<li>' + shape('triangle') + '<span>' + esc(f) + '</span></li>').join('') + '</ul>';
}

function actions(v: CheckPageView): string {
  const d = v.data;
  if (v.step === 'left') {
    return '<p class="cs-status" role="status">Okay. We did not open it. You can close this page.</p><div class="cs-actions"><a class="cs-btn cs-btn-quiet ck-link" href="/">Go to Ghost Operator</a></div>';
  }
  if (v.step === 'confirm') {
    return (
      '<div class="cs-confirm" role="group" aria-labelledby="ck-confirm-title"><h2 id="ck-confirm-title" tabindex="-1">Are you sure?</h2>' +
      '<p>The ghost thinks this link is likely a scam. Open it only if you are sure.</p>' +
      '<div class="cs-actions">' + btn('cs-btn-main', 'data-ck="back"', 'No, go back') + btn('cs-btn-quiet', 'data-ck="open"', 'Yes, open it') + '</div></div>'
    );
  }
  if (d.verdict === 'scam') {
    return '<div class="cs-actions">' + btn('cs-btn-main cs-btn-xl', 'data-ck="leave"', 'Do not open') + btn('cs-btn-quiet ck-small', 'data-ck="still"', 'I still want to open it') + '</div>';
  }
  const parts = [btn('cs-btn-main', 'data-ck="open"', 'Open the link')];
  const approvedNow = v.step === 'approved' || d.approved;
  if (!approvedNow && d.canApprove && v.signedIn) parts.push(btn('cs-btn-quiet', 'data-ck="approve"', 'Approve this site from now on'));
  return '<div class="cs-actions">' + parts.join('') + '</div>';
}

function notes(v: CheckPageView): string {
  const d = v.data;
  const out: string[] = [];
  if (v.step === 'approved') out.push('<p class="cs-status" role="status">Done. This site is approved. Links to it now go straight there.</p>');
  else if (d.approved) out.push('<p class="cs-status">This site is approved already.</p>');
  if (!d.canApprove && d.whyNot !== undefined) out.push('<p class="ck-why-not">' + esc(d.whyNot) + '</p>');
  if (d.canApprove && !d.approved && v.step === 'check' && d.verdict !== 'scam' && !v.signedIn) {
    out.push('<p class="ck-note">To approve a site, sign in on the owner page first. <a href="/owner.html">Open the owner page</a></p>');
  }
  if (v.message !== undefined) out.push('<p class="error" role="alert">' + esc(v.message) + '</p>');
  return out.join('');
}

export function renderCheckPage(v: CheckPageView): string {
  const d = v.data;
  const sim = v.demo ? '<p class="banner-sim"><strong>Simulated.</strong> A made-up check in the demo. Nothing real is opened or saved.</p>' : '';
  return (
    '<div class="cs cs-size-' + v.size + ' ck" data-stage="check" data-step="' + v.step + '" data-verdict="' + d.verdict + '"><div class="cs-main">' + sim +
    '<h1 class="cs-heading" id="cs-heading" tabindex="-1">' + shape('question') + '<span>The ghost is checking this link first</span></h1>' +
    domainHtml(d) + verdictHtml(d) + flagsHtml(d) +
    '<p class="cs-why">We did not open this link.</p>' + notes(v) + actions(v) +
    '<p class="ck-limit">' + esc(LIMIT_NOTE) + '</p>' +
    '</div></div>'
  );
}
