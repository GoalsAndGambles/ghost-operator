// The family phrase setting (Requirement 27.12). Pure HTML. Every dynamic value is escaped.
// The page never receives the answer. The one time it is shown is right after saving, from the response
// that saved it, and it is not kept.

import { escapeHtml } from './render.js';

export type FamilyPhrasePageView = { readonly set: false } | { readonly set: true; readonly question: string; readonly setAt: number };

export interface FamilyPhraseOptions {
  // The normalized answer, only in the render right after it was saved.
  readonly shownOnce?: string;
  readonly demo?: boolean;
}

function day(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function renderFamilyPhrase(view: FamilyPhrasePageView, opts: FamilyPhraseOptions = {}): string {
  const p: string[] = ['<section class="setting" aria-label="Family phrase"><h3>Family phrase</h3>'];
  p.push(
    '<p>An access code can leak. A scammer can trick a family member into reading it out, and a cloned voice proves nothing. ' +
      'A family phrase is a second layer: one question that only your family can answer. ' +
      'It is asked only when a caller gives a valid access code and also asks for money or uses a pressure tactic. ' +
      'A family member who does not ask for money is never asked. A caller without a code is screened as always and is never asked.</p>',
  );
  p.push(
    '<p>If the caller cannot answer in two tries, the call goes to voicemail with the reason, you are alerted, and the code stays on until you tap Revoke. ' +
      'It never blocks a caller.</p>',
  );
  if (opts.demo === true) {
    p.push('<p class="banner-sim"><strong>Demo: this stays in your demo tab. Nothing is stored on a server and no real caller is ever asked.</strong></p>');
  }
  if (opts.shownOnce !== undefined) {
    p.push(
      '<p role="status" id="phrase-shown" class="banner-sim"><strong>Saved.</strong> Your answer will be compared as "' + escapeHtml(opts.shownOnce) +
        '" (lower case, no punctuation). This is the only time you see it. Write it down for your family.</p>',
    );
  }
  if (view.set) {
    p.push('<p id="phrase-state"><strong>On.</strong> Question: ' + escapeHtml(view.question) + '</p>');
    p.push('<p class="note">Set on ' + day(view.setAt) + '. The answer is not shown again. It is kept only as a one-way scrambled value, so nobody can read it back, including you.</p>');
  } else {
    p.push('<p id="phrase-state">Off. Nobody is asked a family question.</p>');
  }
  p.push(
    '<form id="phrase-form">' +
      '<div><label for="phrase-question">Question only your family can answer</label>' +
      '<input id="phrase-question" type="text" maxlength="120" autocomplete="off" placeholder="What was the name of our first dog?"></div>' +
      '<div><label for="phrase-answer">The answer</label>' +
      '<input id="phrase-answer" type="text" maxlength="80" autocomplete="off"></div>' +
      '<p class="note">Choose an answer of one to three plain words. The caller says it aloud and speech recognition can mishear it, so a short, common spelling works best. ' +
      'It must match after lower case, no punctuation and no extra spaces. There is no fuzzy matching, so a close guess does not pass.</p>' +
      '<p><button type="submit" class="small primary">' + (view.set ? 'Change family phrase' : 'Save family phrase') + '</button></p></form>',
  );
  if (view.set) p.push('<p><button type="button" class="small" data-phrase-remove>Remove family phrase</button></p>');
  p.push('<p id="phrase-error" class="error" role="alert"></p></section>');
  return p.join('');
}
