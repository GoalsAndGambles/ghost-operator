// Pure HTML for "Report ready, tap to file" (task 11.2). Every dynamic value is
// escaped. The links go only to the two official pages named in the draft
// (fixed constants), never to anything a caller said. Nothing here submits a
// report: the owner copies the text and files it on the official page.

import { escapeHtml } from './render.js';
import { OPENS_OFFICIAL_NOTE, type ReportDraft, type ReportKind, type ReportTarget } from '../../report/draft.js';

export interface RenderReportOptions {
  // The owner desk can record "I filed it". The judge simulator has nothing to record.
  readonly allowMarkFiled: boolean;
  // The owner ticked I lost money or personal information. Only then is the FBI IC3 page offered.
  readonly lostMoney?: boolean;
  // The judge demo desk: the draft is a made-up call, but the owner can still try marking it filed.
  readonly demo?: boolean;
}

function when(ms: number): string {
  return new Date(ms).toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
}

function host(url: string): string {
  return url.replace(/^https:\/\//, '');
}

function renderTarget(
  t: ReportTarget,
  filedAt: number | undefined,
  opts: RenderReportOptions,
  simulated: boolean,
): string {
  const parts: string[] = [
    '<h3>' + escapeHtml(t.label) + '</h3>',
    '<pre class="report-text" id="report-text-' + t.kind + '" tabindex="0">' + escapeHtml(t.text) + '</pre>',
    simulated
      ? '<p class="note">Official page: ' + escapeHtml(host(t.url)) + ' (not linked for a simulated call). ' + escapeHtml(OPENS_OFFICIAL_NOTE) + '</p><p><button type="button" class="small" data-copy-report="' + t.kind + '">Copy text only</button></p>'
      : '<p class="note">' + escapeHtml(OPENS_OFFICIAL_NOTE) + '</p><p class="row"><a class="btn-link" href="' + escapeHtml(t.url) + '" target="_blank" rel="noopener noreferrer" data-copy-open="' +
      t.kind + '">Copy text and open ' + escapeHtml(host(t.url)) + ' (new tab)</a>' +
      '<button type="button" class="small" data-copy-report="' + t.kind + '">Copy text only</button></p>',
  ];
  if (opts.allowMarkFiled && (!simulated || opts.demo === true) && (t.kind === 'ftc' || t.kind === 'dnc')) {
    parts.push(
      filedAt !== undefined
        ? '<p class="note">You marked this report as filed on ' + escapeHtml(when(filedAt)) + '. Ghost Operator did not file anything.</p>'
        : '<p><button type="button" class="small" data-mark-filed="' + t.kind + '">I filed this report myself</button></p>',
    );
  }
  return parts.join('');
}

export function renderReportPanel(
  draft: ReportDraft,
  filed: Readonly<Partial<Record<ReportKind, number>>>,
  opts: RenderReportOptions,
): string {
  return (
    '<section class="panel" aria-label="Report draft"><h2>Report ready, tap to file</h2>' +
    (draft.simulated ? '<p class="banner-sim"><strong>Simulated.</strong> Made-up call. Do not file this.</p>' : '') +
    '<p>' + escapeHtml(draft.note) + '</p>' +
    '<p class="note">Times are shown in ' + escapeHtml(draft.timeZone) + '. There is no public filing service, so nothing is sent for you.</p>' +
    renderTarget(draft.ftc, filed.ftc, opts, draft.simulated) +
    renderTarget(draft.dnc, filed.dnc, opts, draft.simulated) +
    renderTarget(draft.fcc, undefined, opts, draft.simulated) +
    '<p><label class="check"><input id="lost-money" type="checkbox"' + (opts.lostMoney === true ? ' checked' : '') +
    '> I lost money or personal information</label></p>' +
    (opts.lostMoney === true ? renderTarget(draft.ic3, undefined, opts, draft.simulated) : '') +
    renderTarget(draft.txag, undefined, opts, draft.simulated) +
    '<p class="note">' + escapeHtml(draft.textsNote) + '</p>' +
    '<p id="report-msg" class="note" role="status"></p></section>'
  );
}

// Wire the copy and open behavior. Called by the owner desk and the simulator.
// The link opens in a new tab through its own href; this only copies the text.
// Render the panel, wire it, and redraw when the lost-money box changes.
export function mountReportPanel(
  host: HTMLElement,
  draft: ReportDraft,
  filed: Readonly<Partial<Record<ReportKind, number>>>,
  opts: RenderReportOptions,
  onMarkFiled?: (kind: ReportKind) => void,
): void {
  host.innerHTML = renderReportPanel(draft, filed, opts);
  wireReportPanel(host, onMarkFiled);
  host.querySelector<HTMLInputElement>('#lost-money')?.addEventListener('change', (e) => {
    mountReportPanel(host, draft, filed, { ...opts, lostMoney: (e.target as HTMLInputElement).checked }, onMarkFiled);
    host.querySelector<HTMLInputElement>('#lost-money')?.focus();
  });
}

export function wireReportPanel(host: HTMLElement, onMarkFiled?: (kind: ReportKind) => void): void {
  const say = (m: string): void => {
    const el = host.querySelector('#report-msg');
    if (el) el.textContent = m;
  };
  const copy = (kind: string): void => {
    const text = host.querySelector('#report-text-' + kind)?.textContent ?? '';
    void navigator.clipboard?.writeText(text).then(
      () => say('Text copied. Paste it into the official page.'),
      () => say('Could not copy. Select the text above and copy it yourself.'),
    );
  };
  host.querySelectorAll<HTMLElement>('[data-copy-open]').forEach((a) =>
    a.addEventListener('click', () => copy(a.dataset['copyOpen'] ?? '')),
  );
  host.querySelectorAll<HTMLElement>('[data-copy-report]').forEach((b) =>
    b.addEventListener('click', () => copy(b.dataset['copyReport'] ?? '')),
  );
  host.querySelectorAll<HTMLElement>('[data-mark-filed]').forEach((b) =>
    b.addEventListener('click', () => {
      const kind = b.dataset['markFiled'];
      if (onMarkFiled && (kind === 'ftc' || kind === 'dnc')) onMarkFiled(kind);
    }),
  );
}
