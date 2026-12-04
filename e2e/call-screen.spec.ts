// The call screen (Requirement 28) in the judge simulator, at 375 by 812, 812 by 375 (landscape) and 1280 by 720.
// Every stage is reached with real simulator calls (the real engine, simulated callers). Sizes are measured in the
// browser: button height and gap, font sizes, focus, zoom, scroll. Simulated data only.
import { expect, test, type Page } from '@playwright/test';
import { CALL_PHONE_PORT, CALL_WIDE_PORT } from '../playwright.config';
import { ratio } from './color';
import { showPhone, openIncoming } from './phone-view';

const SIZES = [
  { name: '375 by 812', width: 375, height: 812, port: CALL_PHONE_PORT },
  { name: '812 by 375 (landscape)', width: 812, height: 375, port: CALL_PHONE_PORT },
  { name: '1280 by 720', width: 1280, height: 720, port: CALL_WIDE_PORT },
] as const;

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push('console: ' + m.text());
  });
  return errors;
}

const stage = (page: Page, name: string) => page.locator(`#phone-view [data-stage="${name}"]`);

async function play(page: Page, scenario: string): Promise<void> {
  await page.locator(`.scenario-card[data-scenario="${scenario}"]`).click();
  await showPhone(page);
}

interface Measured {
  buttons: { label: string; w: number; h: number; top: number; bottom: number; boxW: number }[];
  minFont: number;
  headings: { text: string; size: number }[];
  scrollX: number;
}

// Measures what is on screen inside the call screen: the buttons of the visible stage (the warning when it is open),
// the smallest font size of any text, and the sizes of the headings and the verdict.
async function measure(page: Page, host = '#phone-view'): Promise<Measured> {
  return page.evaluate((hostSel) => {
    const root = document.querySelector(hostSel + ' .cs') as HTMLElement;
    const warn = root.querySelector('.cs-warning');
    const scope: Element = warn ?? (root.querySelector('.cs-main') as Element);
    const buttons = Array.from(scope.querySelectorAll<HTMLElement>('.cs-actions .cs-btn, .cs-tools .cs-btn')).filter((b) => b.offsetParent !== null);
    let minFont = 999;
    for (const el of Array.from(root.querySelectorAll('*'))) {
      const own = Array.from(el.childNodes).some((n) => n.nodeType === 3 && (n.textContent ?? '').trim() !== '');
      const r = el.getBoundingClientRect();
      if (!own || r.width === 0 || r.height === 0) continue;
      if (el.closest('.cs-main[inert]') && warn) continue;
      minFont = Math.min(minFont, parseFloat(getComputedStyle(el).fontSize));
    }
    const headings = Array.from(scope.querySelectorAll<HTMLElement>('.cs-heading, .cs-verdict-word, .cs-warning h2, #cs-warn-title'))
      .filter((h) => h.offsetParent !== null || h.id === 'cs-warn-title')
      .map((h) => ({ text: (h.textContent ?? '').trim(), size: parseFloat(getComputedStyle(h).fontSize) }));
    return {
      buttons: buttons.map((b) => {
        const r = b.getBoundingClientRect();
        const box = (b.closest('.cs-actions') ?? b.parentElement ?? b).getBoundingClientRect();
        return { label: (b.textContent ?? '').trim(), w: r.width, h: r.height, top: r.top, bottom: r.bottom, boxW: box.width };
      }),
      minFont,
      headings,
      scrollX: document.documentElement.scrollWidth - window.innerWidth,
    };
  }, host);
}

function expectSenior(m: Measured, where: string, opts: { actions: boolean } = { actions: true }): void {
  expect(m.scrollX, `${where}: horizontal scroll`).toBeLessThanOrEqual(0);
  expect(m.minFont, `${where}: smallest text`).toBeGreaterThanOrEqual(19.99);
  for (const h of m.headings) expect(h.size, `${where}: heading "${h.text}"`).toBeGreaterThanOrEqual(31.99);
  const main = m.buttons.filter((b) => !b.label.startsWith('Larger text'));
  if (opts.actions) expect(main.length, `${where}: has buttons`).toBeGreaterThan(0);
  for (const b of m.buttons) {
    expect(b.h, `${where}: "${b.label}" height`).toBeGreaterThanOrEqual(63.9);
    expect(Math.abs(b.w - b.boxW), `${where}: "${b.label}" is full width of its column`).toBeLessThanOrEqual(1);
  }
  const sorted = [...m.buttons].sort((a, b) => a.top - b.top);
  for (let i = 1; i < sorted.length; i++) {
    const gap = (sorted[i] as { top: number }).top - (sorted[i - 1] as { bottom: number }).bottom;
    // Buttons in two columns (the sideways warning) sit beside each other: only stacked ones have a vertical gap.
    if (gap > -1 && gap < 200) expect(gap, `${where}: gap before "${(sorted[i] as { label: string }).label}"`).toBeGreaterThanOrEqual(15.9);
  }
}

for (const size of SIZES) {
  test.describe(`call screen in the simulator at ${size.name}`, () => {
    test.use({ viewport: { width: size.width, height: size.height }, reducedMotion: 'no-preference' });
    const base = `http://localhost:${size.port}`;

    test('the ghost answers, then it is your turn, with sizes that hold, a one step Block, and after the call', async ({ page }) => {
      const errors = watchErrors(page);
      await page.goto(`${base}/simulator.html`);
      await expect(page.locator('.scenario-card')).toHaveCount(12);
      await play(page, 'real-sounding');

      // Stage 1: only one button, the ghost, the lamp words, the number and the lines.
      await expect(stage(page, 'ghost')).toBeVisible();
      await expect(stage(page, 'ghost').locator('.cs-heading')).toContainText('The ghost is answering');
      await expect(stage(page, 'ghost').locator('.cs-lamp')).toContainText('Lamp');
      await expect(stage(page, 'ghost').locator('.cs-status')).toContainText('Asking');
      const ghostButtons = await stage(page, 'ghost').locator('.cs-actions .cs-btn').allTextContents();
      expect(ghostButtons).toEqual(['Send to voicemail']);
      expectSenior(await measure(page), 'stage 1');

      // Stage 2.
      await expect(stage(page, 'your_turn')).toBeVisible({ timeout: 15_000 });
      await expect(stage(page, 'your_turn').locator('.cs-verdict-word')).toHaveText(/Looks real|Not sure|Likely a scam/);
      await expect(stage(page, 'your_turn').locator('.cs-timer')).toContainText('If you do nothing, the call goes to voicemail in');
      await expect(stage(page, 'your_turn').locator('.cs-heading')).toBeFocused();
      const choices = await stage(page, 'your_turn').locator('.cs-actions .cs-btn').allTextContents();
      expect(choices.slice(0, 3).sort()).toEqual(['Answer the call', 'Block this number', 'Send to voicemail']);
      expectSenior(await measure(page), 'stage 2');
      await expect(stage(page, 'your_turn').getByText('See the details')).toBeVisible();

      // Block asks once and the answer "No" goes back.
      await stage(page, 'your_turn').getByRole('button', { name: 'Block this number' }).click();
      await expect(stage(page, 'your_turn').getByRole('button', { name: 'Yes, block' })).toBeVisible();
      await expect(stage(page, 'your_turn').getByRole('button', { name: 'Answer the call' })).toHaveCount(0);
      expectSenior(await measure(page), 'block question');
      await stage(page, 'your_turn').getByRole('button', { name: 'No, go back' }).click();
      await expect(stage(page, 'your_turn').getByRole('button', { name: 'Block this number' })).toBeFocused();

      // Voicemail has no extra step and reaches the summary.
      await stage(page, 'your_turn').getByRole('button', { name: 'Send to voicemail' }).click();
      await expect(stage(page, 'after')).toBeVisible();
      // The first screen leads with the verdict and one line of why; the four part summary is inside See the details (Requirement 45.5).
      await expect(stage(page, 'after').locator('.cs-verdict-word')).toBeVisible();
      await expect(stage(page, 'after').locator('.cs-main > .plain-summary')).toHaveCount(0);
      await stage(page, 'after').locator('summary').click();
      for (const h of ['What we found', 'What we did', 'What you should do', 'What happens next']) await expect(stage(page, 'after').locator('.cs-details-body .plain-summary').getByText(h)).toBeVisible();
      expectSenior(await measure(page), 'after the call');
      await stage(page, 'after').getByRole('button', { name: 'Done' }).click();
      await expect(page.locator('#phone-view .cs')).toHaveCount(0);
      expect(errors).toEqual([]);
    });

    test('the live guard warning covers the screen, takes focus, keeps it, and only a choice closes it', async ({ page }) => {
      const errors = watchErrors(page);
      await page.goto(`${base}/simulator.html`);
      await play(page, 'friendly-then-gift-cards');

      await expect(stage(page, 'talking')).toBeVisible({ timeout: 20_000 });
      await expect(stage(page, 'talking')).toContainText('The ghost is still listening for scam signs.');
      expectSenior(await measure(page), 'stage 3');

      const dialog = page.locator('#phone-view [role="alertdialog"]');
      await expect(dialog).toBeVisible({ timeout: 15_000 });
      await expect(dialog.locator('#cs-warn-title')).toContainText('Scam warning');
      await expect(dialog.locator('#cs-warn-title')).toBeFocused();
      await expect(dialog.locator('.cs-heard')).toContainText(/gift card/i);
      await expect(dialog.getByRole('button', { name: 'End the call' })).toBeVisible();
      await expect(dialog.getByRole('button', { name: 'I know this caller' })).toBeVisible();
      // It covers the whole viewport.
      const box = await dialog.boundingBox();
      expect(box?.width).toBe(size.width);
      expect(box?.height).toBe(size.height);
      expectSenior(await measure(page), 'warning');

      // End the call is the largest button.
      const end = await dialog.getByRole('button', { name: 'End the call' }).boundingBox();
      const known = await dialog.getByRole('button', { name: 'I know this caller' }).boundingBox();
      expect((end?.height ?? 0) * (end?.width ?? 0)).toBeGreaterThan((known?.height ?? 0) * (known?.width ?? 0));

      // Focus stays inside through Tab and Shift+Tab, and Escape does not close it.
      for (let i = 0; i < 6; i++) {
        await page.keyboard.press('Tab');
        expect(await page.evaluate(() => document.activeElement?.closest('[role="alertdialog"]') !== null)).toBe(true);
      }
      for (let i = 0; i < 4; i++) {
        await page.keyboard.press('Shift+Tab');
        expect(await page.evaluate(() => document.activeElement?.closest('[role="alertdialog"]') !== null)).toBe(true);
      }
      await page.keyboard.press('Escape');
      await expect(dialog).toBeVisible();
      // The page behind it cannot be reached.
      expect(await page.evaluate(() => document.querySelector('#phone-view .cs-main')?.hasAttribute('inert'))).toBe(true);

      // The warning text and the warning buttons reach 7 to 1.
      const pairs = await page.evaluate(() => {
        const out: { label: string; fg: string; bg: string }[] = [];
        const bgOf = (el: Element | null): string => {
          for (let e = el; e; e = e.parentElement) {
            const c = getComputedStyle(e).backgroundColor;
            if (c !== 'rgba(0, 0, 0, 0)' && c !== 'transparent') return c;
          }
          return 'rgb(0, 0, 0)';
        };
        for (const el of Array.from(document.querySelectorAll('[role="alertdialog"] *'))) {
          const own = Array.from(el.childNodes).some((n) => n.nodeType === 3 && (n.textContent ?? '').trim() !== '');
          if (!own) continue;
          out.push({ label: (el.textContent ?? '').trim().slice(0, 30), fg: getComputedStyle(el).color, bg: bgOf(el) });
        }
        return out;
      });
      expect(pairs.length).toBeGreaterThan(4);
      const low = pairs.filter((p) => ratio(p.fg, p.bg) < 7).map((p) => `${p.label} ${p.fg} on ${p.bg} = ${ratio(p.fg, p.bg).toFixed(2)}`);
      expect(low).toEqual([]);

      // "I know this caller" closes it and goes back to "You are talking". The warning never ended the call.
      await dialog.getByRole('button', { name: 'I know this caller' }).click();
      await expect(dialog).toHaveCount(0);
      await expect(stage(page, 'talking')).toBeVisible();
      await expect(stage(page, 'talking').locator('.cs-heading')).toBeFocused();
      await stage(page, 'talking').getByRole('button', { name: 'The call is over' }).click();
      await expect(stage(page, 'after')).toBeVisible();
      expect(errors).toEqual([]);
    });

    test('a valid code that fails the family phrase gets the warning, with See the details and no End the call', async ({ page }) => {
      const errors = watchErrors(page);
      await page.goto(`${base}/simulator.html`);
      await play(page, 'leaked-code');
      const dialog = page.locator('#phone-view [role="alertdialog"]');
      await expect(dialog).toBeVisible({ timeout: 20_000 });
      await expect(dialog).toContainText('did not know the family phrase');
      await expect(dialog.getByRole('button', { name: 'End the call' })).toHaveCount(0);
      await expect(dialog.getByRole('button', { name: 'See the details' })).toBeVisible();
      expectSenior(await measure(page), 'phrase warning');
      await dialog.getByRole('button', { name: 'I know this caller' }).click();
      await expect(stage(page, 'after')).toBeVisible();
      expect(errors).toEqual([]);
    });

    test('a text gets one screen with the verdict, the flags and two buttons, and only guarded links', async ({ page }) => {
      const errors = watchErrors(page);
      await page.goto(`${base}/simulator.html`);
      await page.locator('.scenario-card[data-scenario="text-scam"]').click();
      await showPhone(page);
      const t = stage(page, 'text');
      await expect(t).toBeVisible();
      await expect(t.locator('.cs-heading')).toContainText('A text arrived');
      await expect(t).toContainText('We did not open the link');
      await expect(t.locator('.cs-verdict-word')).toHaveText('Likely a scam');
      expect(await t.locator('.cs-flags li').count()).toBeGreaterThan(0);
      // Requirement 29.14 changed this from no link at all: there is no live link to the raw address. A guarded link goes to this site's check page.
      expect(await t.locator('[href^="http"]').count()).toBe(0);
      expect(await t.locator('a[href^="/check.html?t="]').count()).toBeGreaterThan(0);
      const labels = await t.locator('.cs-actions .cs-btn').allTextContents();
      expect(labels).toEqual(['Block this sender', 'It is fine']);
      expectSenior(await measure(page), 'text');
      await t.getByRole('button', { name: 'Block this sender' }).click();
      await expect(t.getByRole('button', { name: 'Yes, block' })).toBeVisible();
      await t.getByRole('button', { name: 'Yes, block' }).click();
      await expect(t).toContainText('This sender is blocked');
      expect(errors).toEqual([]);
    });

    test('a call connected by the rules shows You are talking and says plainly when nobody is listening', async ({ page }) => {
      await page.goto(`${base}/simulator.html`);
      await play(page, 'valid-code');
      await expect(stage(page, 'talking')).toBeVisible({ timeout: 15_000 });
      await expect(stage(page, 'talking')).toContainText('Nobody is listening for scam signs on this call.');
    });
  });
}

test.describe('the phone view toggle and the detailed view', () => {
  test.use({ viewport: { width: 1280, height: 720 }, reducedMotion: 'no-preference' });
  const base = `http://localhost:${CALL_WIDE_PORT}`;

  test('at 1280 the detailed view stays the default and the toggle switches both ways', async ({ page }) => {
    await page.goto(`${base}/simulator.html`);
    await page.locator('.scenario-card[data-scenario="real-sounding"]').click();
    await expect(page.locator('#decision .verdict, #decision [aria-label="Screening"]').first()).toBeVisible();
    await expect(page.locator('#phone-view')).toBeHidden();
    const toggle = page.locator('#view-toggle');
    await expect(toggle).toHaveText('Phone view');
    await toggle.click();
    await expect(page.locator('#phone-view')).toBeVisible();
    await expect(page.locator('#owner-card-wrap')).toBeHidden();
    await expect(page.locator('.result-top')).toBeHidden();
    await expect(toggle).toHaveText('Detailed view');
    await toggle.click();
    await expect(page.locator('#phone-view')).toBeHidden();
    await page.locator('#see-details > summary').click();
    await expect(page.locator('#owner-card-wrap')).toBeVisible({ timeout: 15_000 });
  });
});

test.describe('a warning the owner cannot see does not take over the page', () => {
  test.use({ viewport: { width: 1280, height: 720 }, reducedMotion: 'no-preference' });
  const base = `http://localhost:${CALL_WIDE_PORT}`;

  test('in the detailed view nothing is inert, and the warning opens when the phone view is shown', async ({ page }) => {
    await page.goto(`${base}/simulator.html`);
    await page.locator('.scenario-card[data-scenario="leaked-code"]').click();
    await page.locator('#see-details > summary').click();
    await expect(page.locator('#owner-card-wrap')).toBeVisible({ timeout: 15_000 });
    // The warning has been pending for a while by now, in a view that is not on screen.
    await page.waitForTimeout(2500);
    expect(await page.evaluate(() => document.querySelectorAll('[inert]').length)).toBe(0);
    await page.getByRole('button', { name: 'Make your own caller' }).click();
    await expect(page.locator('#own-caller')).toBeVisible();
    await page.locator('#view-toggle').click();
    const dialog = page.locator('#phone-view [role="alertdialog"]');
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('#cs-warn-title')).toBeFocused({ timeout: 5_000 });
    await dialog.getByRole('button', { name: 'I know this caller' }).click();
    await expect(page.locator('#phone-view [data-stage="after"]')).toBeVisible();
    await page.locator('#view-toggle').click();
    expect(await page.evaluate(() => document.querySelectorAll('[inert]').length)).toBe(0);
  });
});
test.describe('text zoom and the Larger text switch', () => {
  test.use({ viewport: { width: 375, height: 812 }, reducedMotion: 'no-preference' });
  const base = `http://localhost:${CALL_PHONE_PORT}`;

  test('at 200 percent every button can be reached and nothing scrolls sideways', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto(`${base}/simulator.html`);
    await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
    await play(page, 'real-sounding');
    await expect(stage(page, 'your_turn')).toBeVisible({ timeout: 15_000 });
    const buttons = stage(page, 'your_turn').locator('.cs-actions .cs-btn');
    expect(await buttons.count()).toBe(3);
    for (let i = 0; i < 3; i++) {
      await buttons.nth(i).scrollIntoViewIfNeeded();
      const r = await buttons.nth(i).boundingBox();
      expect(r?.x ?? -1).toBeGreaterThanOrEqual(0);
      expect((r?.x ?? 0) + (r?.width ?? 9999)).toBeLessThanOrEqual(375);
      expect(r?.height ?? 0).toBeGreaterThanOrEqual(63.9);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    expect(errors).toEqual([]);
  });

  test('at a page zoom of 200 percent (a 188 px wide window) the warning buttons stay in view and nothing scrolls sideways', async ({ page }) => {
    await page.setViewportSize({ width: 188, height: 406 });
    await page.goto(`${base}/simulator.html`);
    await play(page, 'leaked-code');
    const dialog = page.locator('#phone-view [role="alertdialog"]');
    await expect(dialog).toBeVisible({ timeout: 20_000 });
    for (const name of ['See the details', 'I know this caller']) {
      const b = dialog.getByRole('button', { name });
      await b.scrollIntoViewIfNeeded();
      const r = await b.boundingBox();
      expect(r?.x ?? -1).toBeGreaterThanOrEqual(0);
      expect((r?.x ?? 0) + (r?.width ?? 9999)).toBeLessThanOrEqual(188);
    }
    // The call screen itself never reaches past the window. (The scenario grid above it is the old page and is not part of the call screen.)
    expect(await page.evaluate(() => Math.max(0, ...Array.from(document.querySelectorAll('[role="alertdialog"], [role="alertdialog"] *')).map((e) => e.getBoundingClientRect().right)) - window.innerWidth)).toBeLessThanOrEqual(0);
  });

  test('the Larger text switch has three sizes, is remembered, and the minimums hold without it', async ({ page }) => {
    await page.goto(`${base}/simulator.html`);
    await play(page, 'real-sounding');
    await expect(stage(page, 'your_turn')).toBeVisible({ timeout: 15_000 });
    const body = stage(page, 'your_turn').locator('.cs-why');
    const size = async (): Promise<number> => parseFloat(await body.evaluate((e) => getComputedStyle(e).fontSize));
    expect(await size()).toBeGreaterThanOrEqual(20);
    const sw = stage(page, 'your_turn').getByRole('button', { name: /Larger text/ });
    await expect(sw).toContainText('Normal');
    await sw.click();
    await expect(sw).toContainText('Large');
    const large = await size();
    expect(large).toBeGreaterThan(20);
    await sw.click();
    await expect(sw).toContainText('Largest');
    expect(await size()).toBeGreaterThan(large);
    expect(await page.evaluate(() => window.localStorage.getItem('ghost-call-text-size'))).toBe('2');
    await page.reload();
    await play(page, 'real-sounding');
    await expect(stage(page, 'your_turn').getByRole('button', { name: /Larger text/ })).toContainText('Largest', { timeout: 15_000 });
    await page.evaluate(() => window.localStorage.removeItem('ghost-call-text-size'));
  });

  test('a warning vibrates only after a touch and never under reduced motion, and plays no sound', async ({ page }) => {
    await page.addInitScript(() => {
      (window as unknown as { __buzz: number[][] }).__buzz = [];
      Object.defineProperty(navigator, 'vibrate', { configurable: true, value: (p: number[]) => { (window as unknown as { __buzz: number[][] }).__buzz.push(p); return true; } });
    });
    await page.goto(`${base}/simulator.html`);
    await play(page, 'leaked-code');
    await expect(page.locator('#phone-view [role="alertdialog"]')).toBeVisible({ timeout: 20_000 });
    // The scenario button click was a touch, so the buzz fired once.
    expect(await page.evaluate(() => (window as unknown as { __buzz: number[][] }).__buzz.length)).toBe(1);
    expect(await page.evaluate(() => document.querySelectorAll('audio, video').length)).toBe(0);

    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(`${base}/simulator.html`);
    await page.evaluate(() => { (window as unknown as { __buzz: number[][] }).__buzz = []; });
    await play(page, 'leaked-code');
    await expect(page.locator('#phone-view [role="alertdialog"]')).toBeVisible({ timeout: 20_000 });
    expect(await page.evaluate(() => (window as unknown as { __buzz: number[][] }).__buzz.length)).toBe(0);
  });
});

// The demo desk: "See an incoming call" plays a simulated call through the same call screen, and "See an incoming text" the text.
for (const size of SIZES) {
  test.describe(`call screen on the demo desk at ${size.name}`, () => {
    test.use({ viewport: { width: size.width, height: size.height }, reducedMotion: 'no-preference' });
    const base = `http://localhost:${size.port}`;
    const d = (page: Page, name: string) => page.locator(`#desk-phone [data-stage="${name}"]`);

    test('See an incoming call plays a held call, a guard warning, a family phrase warning and a rules decision', async ({ page }) => {
      const errors = watchErrors(page);
      await page.goto(`${base}/owner.html?demo=1`);
      await expect(page.getByRole('heading', { name: 'Decision log' })).toBeVisible();
      await expect(page.locator('#incoming')).toContainText('not your phone');
      await openIncoming(page);
      const see = page.getByRole('button', { name: 'See an incoming call' });

      // 1. A held call: ghost, then your turn.
      await see.click();
      await expect(d(page, 'ghost')).toBeVisible();
      expectSenior(await measure(page, '#desk-phone'), 'desk ghost');
      await expect(d(page, 'your_turn')).toBeVisible({ timeout: 15_000 });
      expectSenior(await measure(page, '#desk-phone'), 'desk your turn');
      await d(page, 'your_turn').getByRole('button', { name: 'Send to voicemail' }).click();
      await expect(d(page, 'after')).toBeVisible();
      expectSenior(await measure(page, '#desk-phone'), 'desk after');

      // 2. A connected call with a live guard warning.
      await see.click();
      await expect(d(page, 'talking')).toBeVisible({ timeout: 20_000 });
      const dialog = page.locator('#desk-phone [role="alertdialog"]');
      await expect(dialog).toBeVisible({ timeout: 15_000 });
      await expect(dialog.locator('#cs-warn-title')).toBeFocused();
      expectSenior(await measure(page, '#desk-phone'), 'desk warning');
      await dialog.getByRole('button', { name: 'End the call' }).click();
      await expect(dialog).toHaveCount(0);

      // 3. A valid code that failed the family phrase.
      await see.click();
      await expect(page.locator('#desk-phone [role="alertdialog"]')).toContainText('did not know the family phrase', { timeout: 20_000 });
      await page.locator('#desk-phone [role="alertdialog"]').getByRole('button', { name: 'See the details' }).click();
      await expect(d(page, 'after').locator('details.cs-details')).toHaveAttribute('open', '');

      // 4. Done goes back to the desk.
      await d(page, 'after').getByRole('button', { name: 'Done' }).click();
      await expect(page.locator('#desk-phone .cs')).toHaveCount(0);
      expect(errors).toEqual([]);
    });

    test('See an incoming text plays the text screen', async ({ page }) => {
      const errors = watchErrors(page);
      await page.goto(`${base}/owner.html?demo=1`);
      await openIncoming(page);
      await page.getByRole('button', { name: 'See an incoming text' }).click();
      await expect(d(page, 'text')).toBeVisible();
      await expect(d(page, 'text')).toContainText('We did not open the link');
      expect(await d(page, 'text').locator('[href^="http"]').count()).toBe(0);
      expect(await d(page, 'text').locator('a[href^="/check.html?t="]').count()).toBeGreaterThan(0);
      expectSenior(await measure(page, '#desk-phone'), 'desk text');
      expect(errors).toEqual([]);
    });
  });
}
