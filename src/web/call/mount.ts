// The call screen in the browser (Requirement 28). It draws renderCallScreen / renderTextScreen, keeps the
// small amount of page state (the one Block question, answered warnings, the text size), and manages
// focus: the heading takes focus when the stage changes, and the scam warning is a real alert dialog that
// takes focus, keeps it, and closes only through one of its buttons.
//
// This is a web page the owner opens from an alert. It cannot replace the phone's own incoming call screen.
// It never ends or blocks a call by itself: every action is the owner's tap, handed to the page that mounted it.

import '../shared/call.css';
import type { ReviewCard } from '../../owner/card.js';
import { isOwnerAction, type OwnerAction } from '../../owner/calls.js';
import { PHRASE_WARNING_ID, callStage, pendingWarning, type CallStage } from '../../owner/call-stage.js';
import { renderCallScreen, renderLine, renderTextScreen, statusOf, type CallScreenView, type ScreenLine, type TextLink, type TextSize } from './render.js';

export const TEXT_SIZE_KEY = 'ghost-call-text-size';
// The pattern for the warning buzz: short, long gap, short. Used once per new warning.
export const VIBRATE_PATTERN: readonly number[] = [200, 100, 200];

export interface MountOptions {
  // The owner chose. Resolve when the choice was saved (or throw to show an error).
  readonly onDecide?: (action: OwnerAction) => Promise<void> | void;
  // The owner answered a guard warning. Resolve with a plain message to show.
  readonly onGuard?: (hitId: string, kind: 'end' | 'known') => Promise<string | void> | string | void;
  readonly onDone?: () => void;
  readonly onTextChoice?: (choice: 'block' | 'fine') => void;
  // The full review card for "See the details", as HTML or as a node the page already wires.
  readonly detailsHtml?: (card: ReviewCard) => string;
  readonly detailsNode?: HTMLElement;
}

export interface CallInput {
  readonly card: ReviewCard;
  readonly lines?: readonly ScreenLine[];
  readonly screening?: boolean;
}

export interface TextInput {
  readonly suspicious: boolean;
  readonly flags: readonly string[];
  readonly simulated: boolean;
  // 'email' draws the same screen as An email arrived (Requirement 31). Guarded links, if any (Requirement 29).
  readonly kind?: 'text' | 'email';
  readonly links?: readonly TextLink[];
}

export interface CallScreenHandle {
  showCall(input: CallInput): void;
  showText(input: TextInput): void;
  stage(): CallStage | 'text' | 'none';
  destroy(): void;
}

function readSize(): TextSize {
  try {
    const v = Number(window.localStorage.getItem(TEXT_SIZE_KEY));
    return v === 1 || v === 2 ? v : 0;
  } catch {
    return 0;
  }
}

function writeSize(size: TextSize): void {
  try {
    window.localStorage.setItem(TEXT_SIZE_KEY, String(size));
  } catch {
    // A browser that will not store it still shows the chosen size for this visit.
  }
}

// Browsers ignore vibration until the owner has touched the page. This listens from the moment the page loads this module,
// so a tap that started the call counts, and the code never tries before then.
let touched = false;
if (typeof window !== 'undefined') {
  for (const ev of ['pointerdown', 'keydown', 'touchstart']) window.addEventListener(ev, () => { touched = true; }, { capture: true, passive: true });
}

const FOCUSABLE = 'button:not([disabled]), summary, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';

export function mountCallScreen(host: HTMLElement, opts: MountOptions = {}): CallScreenHandle {
  const live = document.createElement('div');
  live.className = 'visually-hidden';
  live.setAttribute('role', 'status');
  live.setAttribute('aria-live', 'polite');
  const root = document.createElement('div');
  root.className = 'cs-root';
  host.replaceChildren(live, root);

  let mode: 'none' | 'call' | 'text' = 'none';
  let card: ReviewCard | undefined;
  let cardAt = Date.now();
  let lines: readonly ScreenLine[] = [];
  let screening = false;
  let over = false;
  let confirming = false;
  let busy = false;
  let detailsOpen = false;
  let notice = '';
  const answered = new Set<string>();
  let size: TextSize = readSize();
  let text: TextInput | undefined;
  let textResult: 'blocked' | 'fine' | 'deleted' | undefined;
  let lastSig = '';
  let lastStage: string = '';
  let renderedLines = 0;
  const buzzed = new Set<string>();
  let warningOpen = false;
  const inerted: Element[] = [];

  const shown = (): boolean => host.getClientRects().length > 0;

  function secondsLeft(): number {
    return card === undefined ? 0 : Math.max(0, card.secondsLeft - Math.floor((Date.now() - cardAt) / 1000));
  }

  function view(): CallScreenView {
    return {
      card: card as ReviewCard,
      screening,
      over,
      answered: [...answered],
      lines,
      secondsLeft: secondsLeft(),
      confirming,
      size,
      busy,
      detailsOpen,
      ...(opts.detailsHtml !== undefined && card !== undefined ? { detailsHtml: opts.detailsHtml(card) } : {}),
    };
  }

  function descriptor(): string | undefined {
    const a = document.activeElement;
    if (a === null || !root.contains(a)) return undefined;
    for (const attr of ['data-choice', 'data-act', 'data-warn', 'data-confirm', 'data-text', 'data-text-confirm']) {
      const v = a.getAttribute(attr);
      if (v !== null) return '[' + attr + '="' + v + '"]';
    }
    return a.tagName === 'SUMMARY' ? 'summary' : undefined;
  }

  function buzz(id: string): void {
    if (buzzed.has(id)) return;
    buzzed.add(id);
    if (!touched) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    if (typeof navigator.vibrate === 'function') navigator.vibrate([...VIBRATE_PATTERN]);
  }

  function trapKeys(e: KeyboardEvent): void {
    if (!warningOpen) return;
    const dialog = root.querySelector('.cs-warning');
    if (dialog === null) return;
    if (e.key === 'Escape') {
      // Only a choice closes the warning.
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (e.key !== 'Tab') return;
    const items = [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.offsetParent !== null || el === document.activeElement);
    const heading = dialog.querySelector<HTMLElement>('#cs-warn-title');
    const ring = heading === null ? items : [heading, ...items];
    if (ring.length === 0) return;
    const i = ring.indexOf(document.activeElement as HTMLElement);
    const next = e.shiftKey ? (i <= 0 ? ring.length - 1 : i - 1) : i === -1 || i === ring.length - 1 ? 0 : i + 1;
    e.preventDefault();
    ring[next]?.focus();
  }

  function keepFocus(e: FocusEvent): void {
    if (!warningOpen) return;
    const dialog = root.querySelector('.cs-warning');
    if (dialog !== null && e.target instanceof Node && !dialog.contains(e.target)) {
      root.querySelector<HTMLElement>('#cs-warn-title')?.focus({ preventScroll: true });
    }
  }

  function openWarning(): void {
    if (warningOpen) return;
    warningOpen = true;
    for (const el of Array.from(document.body.children)) {
      if (el.contains(host) || el.hasAttribute('inert')) continue;
      el.setAttribute('inert', '');
      inerted.push(el);
    }
    document.addEventListener('keydown', trapKeys, true);
    document.addEventListener('focusin', keepFocus, true);
  }

  function closeWarning(): void {
    if (!warningOpen) return;
    warningOpen = false;
    for (const el of inerted.splice(0)) el.removeAttribute('inert');
    document.removeEventListener('keydown', trapKeys, true);
    document.removeEventListener('focusin', keepFocus, true);
  }

  function announce(): void {
    live.textContent = root.querySelector('#cs-warn-title, #cs-heading')?.textContent?.trim() ?? '';
  }

  function afterRender(stage: string, active: string | undefined): void {
    if (notice !== '') root.querySelector('.cs-main')?.insertAdjacentHTML('afterbegin', '<p class="cs-notice" role="status"></p>');
    const n = root.querySelector('.cs-notice');
    if (n !== null) n.textContent = notice;
    if (opts.detailsNode !== undefined) root.querySelector('.cs-details-body')?.append(opts.detailsNode);
    const changed = stage !== lastStage;
    lastStage = stage;
    if (stage === 'warning' && !shown()) {
      // The call screen is not on screen (the simulator's detailed view): it must not take over a page the owner is not looking at.
      closeWarning();
      return;
    }
    if (stage === 'warning') {
      openWarning();
      // The screen under the warning cannot be reached while the warning is open.
      root.querySelector('.cs-main')?.setAttribute('inert', '');
      const w = card === undefined ? undefined : pendingWarning(view());
      if (w !== undefined) buzz(w.id);
      root.querySelector<HTMLElement>('#cs-warn-title')?.focus({ preventScroll: true });
      if (changed) announce();
      return;
    }
    const wasOpen = warningOpen;
    closeWarning();
    if (changed || wasOpen) {
      const target = root.querySelector<HTMLElement>('#cs-heading');
      target?.focus({ preventScroll: true });
      announce();
      return;
    }
    if (active !== undefined) root.querySelector<HTMLElement>(active)?.focus({ preventScroll: true });
  }

  function paint(html: string, stage: string): void {
    const sig = html.replace(/<p class="cs-timer">[^<]*<\/p>/, '');
    if (sig === lastSig) {
      const t = root.querySelector('.cs-timer');
      if (t !== null) t.textContent = html.match(/<p class="cs-timer">([^<]*)<\/p>/)?.[1]?.replace(/&#39;/g, "'") ?? t.textContent;
      return;
    }
    lastSig = sig;
    const active = descriptor();
    const open = root.querySelector('.cs-details')?.hasAttribute('open') === true;
    if (open) detailsOpen = true;
    if (opts.detailsNode !== undefined && opts.detailsNode.parentElement !== null) opts.detailsNode.remove();
    root.innerHTML = html;
    afterRender(stage, active);
  }

  function render(): void {
    if (mode === 'call' && card !== undefined) {
      const v = view();
      const stage = callStage(v);
      // While the ghost is still asking, new lines are added to the list, so a screen reader hears each line once.
      const list = root.querySelector('.cs-lines');
      if (stage === 'ghost' && lastStage === 'ghost' && list !== null && lines.length > renderedLines && !busy) {
        list.insertAdjacentHTML('beforeend', lines.slice(renderedLines).map(renderLine).join(''));
        renderedLines = lines.length;
        const st = root.querySelector('.cs-status');
        if (st !== null) st.textContent = statusOf(lines);
        lastSig = renderCallScreen(v).replace(/<p class="cs-timer">[^<]*<\/p>/, '');
        return;
      }
      renderedLines = lines.length;
      paint(renderCallScreen(v), stage);
    } else if (mode === 'text' && text !== undefined) {
      paint(renderTextScreen({ ...text, confirming, size, ...(textResult === undefined ? {} : { result: textResult }) }), 'text');
    }
  }

  async function decide(action: OwnerAction): Promise<void> {
    busy = true;
    confirming = false;
    render();
    try {
      await opts.onDecide?.(action);
    } catch {
      notice = 'We could not save that. Please tap again.';
    } finally {
      busy = false;
      render();
    }
  }

  async function warn(kind: 'end' | 'known' | 'details'): Promise<void> {
    if (card === undefined) return;
    const w = pendingWarning(view());
    if (w === undefined) return;
    if (kind === 'details') {
      answered.add(w.id);
      detailsOpen = true;
      render();
      root.querySelector('.cs-details')?.scrollIntoView?.({ block: 'start' });
      return;
    }
    busy = true;
    try {
      if (w.id !== PHRASE_WARNING_ID) {
        const msg = await opts.onGuard?.(w.id, kind);
        notice = typeof msg === 'string' ? msg : kind === 'end' ? 'You chose to end the call.' : 'Okay. No more warnings on this call.';
      }
      answered.add(w.id);
    } catch {
      notice = 'We could not save that. Please tap again.';
    } finally {
      busy = false;
      render();
    }
  }

  function onClick(e: MouseEvent): void {
    const el = (e.target as Element | null)?.closest<HTMLElement>('[data-choice], [data-confirm], [data-act], [data-warn], [data-text], [data-text-confirm], [data-decision]');
    if (el === null || el === undefined || !root.contains(el) || busy) return;
    const d = el.dataset;
    notice = '';
    if (d['decision'] !== undefined) {
      // A button on the full review card in See the details. A page that wires its own card (detailsNode) handles its own buttons.
      if (opts.detailsNode === undefined && isOwnerAction(d['decision'])) void decide(d['decision']);
    } else if (d['choice'] !== undefined) {
      if (d['choice'] === 'block') {
        confirming = true;
        render();
        root.querySelector<HTMLElement>('#cs-confirm-title')?.focus({ preventScroll: true });
      } else void decide(d['choice'] === 'connect' ? 'connect' : 'voicemail');
    } else if (d['confirm'] !== undefined) {
      if (d['confirm'] === 'yes') void decide('block');
      else {
        confirming = false;
        render();
        root.querySelector<HTMLElement>('[data-choice="block"]')?.focus({ preventScroll: true });
      }
    } else if (d['warn'] !== undefined) {
      void warn(d['warn'] === 'end' ? 'end' : d['warn'] === 'details' ? 'details' : 'known');
    } else if (d['act'] === 'over') {
      over = true;
      render();
    } else if (d['act'] === 'done') {
      opts.onDone?.();
    } else if (d['act'] === 'size') {
      size = ((size + 1) % 3) as TextSize;
      writeSize(size);
      lastSig = '';
      render();
    } else if (d['text'] !== undefined) {
      if (d['text'] === 'block') {
        confirming = true;
        render();
        root.querySelector<HTMLElement>('#cs-confirm-title')?.focus({ preventScroll: true });
      } else if (d['text'] === 'delete') {
        // Advice only: Ghost Operator never touches the mailbox.
        textResult = 'deleted';
        render();
      } else {
        textResult = 'fine';
        opts.onTextChoice?.('fine');
        render();
      }
    } else if (d['textConfirm'] !== undefined) {
      confirming = false;
      if (d['textConfirm'] === 'yes') {
        textResult = 'blocked';
        opts.onTextChoice?.('block');
      }
      render();
    }
  }

  const onToggle = (e: Event): void => {
    if ((e.target as Element).classList.contains('cs-details')) detailsOpen = (e.target as HTMLDetailsElement).open;
  };
  root.addEventListener('click', onClick);
  root.addEventListener('toggle', onToggle, true);

  const tick = window.setInterval(() => {
    if (mode !== 'call' || card === undefined) return;
    // The page can show or hide the call screen (the simulator's toggle): the warning follows what is on screen.
    if (callStage(view()) === 'warning' && shown() !== warningOpen) {
      lastSig = '';
      lastStage = '';
      render();
      return;
    }
    const t = root.querySelector('.cs-timer');
    if (t !== null) render();
  }, 1000);

  return {
    showCall(input): void {
      if (mode !== 'call' || card?.callId !== input.card.callId) {
        answered.clear();
        over = false;
        confirming = false;
        notice = '';
        detailsOpen = false;
        lastSig = '';
        lastStage = '';
        renderedLines = 0;
      }
      mode = 'call';
      if (card !== input.card) cardAt = Date.now();
      card = input.card;
      lines = input.lines ?? lines;
      screening = input.screening ?? false;
      render();
    },
    showText(input): void {
      mode = 'text';
      text = input;
      textResult = undefined;
      confirming = false;
      lastSig = '';
      lastStage = '';
      render();
    },
    stage(): CallStage | 'text' | 'none' {
      if (mode === 'text') return 'text';
      return mode === 'call' && card !== undefined ? callStage(view()) : 'none';
    },
    destroy(): void {
      window.clearInterval(tick);
      closeWarning();
      root.removeEventListener('click', onClick);
      host.replaceChildren();
    },
  };
}
