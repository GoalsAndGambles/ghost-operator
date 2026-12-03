// Requirement 38.14: on the real owner page, the simple home puts the desk first. The CSS order already does that on screen; this
// moves the same panels in the page itself, so the reading order of a screen reader and the keyboard order match what is shown.
// "Just looking?", "No call to review" and "Call alerts" go after the desk. A live call or waiting caller card, the call screen,
// an opened review link and a guard warning stay above it. The full view and the demo desk keep the original order.
export function placeDesk(app: HTMLElement | null, desk: HTMLElement, simpleHome: boolean): void {
  if (app === null || desk.parentElement !== app) return;
  const entry = app.querySelector<HTMLElement>(':scope > #demo-entry');
  const waiting = app.querySelector<HTMLElement>(':scope > #waiting');
  const review = app.querySelector<HTMLElement>(':scope > #review');
  const alerts = app.querySelector<HTMLElement>(':scope > #alerts');
  const footer = app.querySelector<HTMLElement>(':scope > footer');
  // The demo desk has none of these panels.
  if (entry === null || waiting === null || review === null || alerts === null) return;
  const after = (el: HTMLElement): boolean => (desk.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
  if (simpleHome) {
    const keepReviewAbove = app.classList.contains('has-review');
    for (const el of keepReviewAbove ? [entry, alerts] : [entry, review, alerts]) if (!after(el)) app.insertBefore(el, footer);
  } else {
    if (after(entry)) app.insertBefore(entry, waiting);
    for (const el of [review, alerts]) if (after(el)) app.insertBefore(el, desk);
  }
}
