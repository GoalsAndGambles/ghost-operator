// Pure HTML for the link guard on the owner page (Requirement 29): the "Check a link" box, the guarded links under a
// text or an email, and the "Approved sites" list. Every dynamic value is escaped. A link here is always a guarded
// link (a same-origin check page address), never the raw address.

import { LIMIT_NOTE } from '../check/render.js';
import { checkHref, type GuardedLinkView } from '../shared/link-href.js';
import { escapeHtml } from './render.js';

export interface ApprovedSiteView {
  readonly domain: string;
  readonly at: number;
}

export function renderGuardedLinks(links: readonly GuardedLinkView[] | undefined, demoSession?: string): string {
  if (links === undefined || links.length === 0) return '';
  return (
    '<ul class="plain guarded-links" aria-label="Guarded links">' +
    links.map((l) => '<li><a class="btn-link" href="' + escapeHtml(checkHref(l.token, demoSession)) + '">Check first: ' + escapeHtml(l.host) + '</a></li>').join('') +
    '</ul>'
  );
}

function day(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function renderApprovedSites(sites: readonly ApprovedSiteView[]): string {
  return (
    '<h3 id="approved-heading">Approved sites (<span id="approved-count">' + sites.length + '</span>)</h3>' +
    '<p class="note">A link to one of these sites goes straight there. Anything that looks like a copy of a real site, a short link or a raw number address can never be approved.</p>' +
    (sites.length === 0
      ? '<p class="note">No approved sites yet. Approve one from the check page.</p>'
      : '<ul class="plain" aria-labelledby="approved-heading">' +
        sites
          .map(
            (s) =>
              '<li><span>' + escapeHtml(s.domain) + ' <span class="note">approved ' + escapeHtml(day(s.at)) + '</span></span>' +
              '<button type="button" class="small" data-site-remove="' + escapeHtml(s.domain) + '" aria-label="Remove ' + escapeHtml(s.domain) + ' from the approved sites">Remove</button></li>',
          )
          .join('') +
        '</ul>')
  );
}

export function renderLinksTab(sites: readonly ApprovedSiteView[]): string {
  return (
    '<h2>Links</h2>' +
    '<p class="note">' + escapeHtml(LIMIT_NOTE) + ' On Android you can also share a link to Ghost Operator from another app.</p>' +
    '<h3>Check a link</h3><p class="note">Paste a link. The ghost makes a check page for it. Nothing is opened, fetched or previewed.</p>' +
    '<form id="link-form"><label for="link-text">Link</label><input id="link-text" type="text" inputmode="url" autocomplete="off" maxlength="2000" placeholder="https://example.com/page">' +
    '<p><button type="submit" class="small primary">Check this link</button></p></form><p id="link-error" class="error" role="alert"></p><div id="link-result" aria-live="polite"></div>' +
    renderApprovedSites(sites) +
    '<p id="site-error" class="error" role="alert"></p>'
  );
}
