// The pitch page at a desktop and a phone width (Requirement 26). Simulated data only: the scenes ask the
// local simulator API, and nothing leaves this machine. Each width has its own server (playwright.config.ts)
// so one play-through (8 requests) never meets the simulator rate limit (30 a minute per client).
import { expect, test, type Page } from '@playwright/test';
import { PITCH_CONTROLS_PORT, PITCH_NARROW_PORT, PITCH_WIDE_PORT } from '../playwright.config';
import { MAX_TOTAL_MS, SCENES, TOTAL_MS, simulatorRequestBudget } from '../src/web/pitch/scenes';

const SIZES = [
  { name: '1280', width: 1280, height: 720, port: PITCH_WIDE_PORT },
  { name: '375', width: 375, height: 812, port: PITCH_NARROW_PORT },
];

function watch(page: Page, base: string): { external: string[]; errors: string[]; sim: string[] } {
  const seen = { external: [] as string[], errors: [] as string[], sim: [] as string[] };
  page.on('request', (r) => {
    if (!r.url().startsWith(base) && !r.url().startsWith('data:')) seen.external.push(r.url());
    if (r.url().startsWith(base + '/api/sim/')) seen.sim.push(r.method() + ' ' + r.url().slice(base.length));
  });
  page.on('pageerror', (e) => seen.errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') seen.errors.push(m.text()); });
  return seen;
}

async function settled(page: Page): Promise<void> {
  await expect(page.locator('.scene')).toBeVisible();
  await expect(page.locator('.loading')).toHaveCount(0);
  await expect(page.locator('.scene-fail')).toHaveCount(0);
}

const heading = (page: Page) => page.locator('#scene-title');

for (const size of SIZES) {
  const BASE = `http://localhost:${size.port}`;

  test.describe(`pitch page at ${size.name}px wide`, () => {
    test.use({ viewport: { width: size.width, height: size.height }, reducedMotion: 'no-preference' });

    test('the poster: one h1, a large Play button, and nothing plays until it is pressed', async ({ page }) => {
      const seen = watch(page, BASE);
      await page.clock.install({ time: new Date('2026-12-01T10:00:00Z') });
      await page.goto(`${BASE}/pitch.html`);
      await page.clock.pauseAt(new Date('2026-12-01T10:00:05Z'));
      await expect(page.locator('h1')).toHaveCount(1);
      await expect(page.locator('h1')).toContainText('Ghost Operator');
      const play = page.getByRole('button', { name: 'Play the pitch' });
      await expect(play).toBeVisible();
      expect((await play.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(64);
      await page.clock.runFor(60_000);
      await expect(page.locator('.scene')).toHaveCount(0);
      await expect(page.locator('#progress-name')).toHaveText('Press Play to begin');
      expect(seen.sim).toEqual([]);
      expect(await page.evaluate(() => getComputedStyle(document.querySelector('.poster .operator') as Element).animationName)).toBe('none');
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
      expect(seen.errors).toEqual([]);
    });

    test('Play auto-advances through every scene in the configured time, and ends on the end card', async ({ page }) => {
      const seen = watch(page, BASE);
      expect(TOTAL_MS).toBeLessThanOrEqual(MAX_TOTAL_MS);
      expect(MAX_TOTAL_MS).toBe(170_000);
      await page.clock.install({ time: new Date('2026-12-01T10:00:00Z') });
      await page.goto(`${BASE}/pitch.html`);
      await page.clock.pauseAt(new Date('2026-12-01T10:00:05Z'));
      await page.getByRole('button', { name: 'Play the pitch' }).click();
      await expect(heading(page)).toHaveText('1. The problem');
      await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
      for (let i = 0; i < SCENES.length - 1; i++) {
        const scene = SCENES[i];
        const nextScene = SCENES[i + 1];
        if (scene === undefined || nextScene === undefined) throw new Error('scene');
        await page.clock.runFor(scene.durationMs - 500);
        await expect(heading(page)).toContainText(scene.title);
        await page.clock.runFor(500);
        await expect(heading(page)).toHaveText(`${nextScene.number}. ${nextScene.title}`);
        await expect(page.locator('#announce')).toHaveText(`Scene ${nextScene.number} of ${SCENES.length}: ${nextScene.title}`);
        const last = SCENES[SCENES.length - 1];
        if (last !== undefined && nextScene.number === last.number) break;
      }
      await page.clock.runFor(SCENES[SCENES.length - 1]?.durationMs ?? 0);
      await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
      await expect(page.locator('[role="progressbar"]')).toHaveAttribute('aria-valuenow', '100');
      await expect(page.locator('.end-card')).toContainText('Number, please?');
      expect(seen.sim.length).toBeLessThanOrEqual(simulatorRequestBudget());
      expect(seen.sim.length).toBeLessThan(30);
      expect(seen.external).toEqual([]);
      expect(seen.errors).toEqual([]);
    });

    test('every scene is reachable from the list, shows its criteria, says Simulated, and draws what the simulator returns', async ({ page }) => {
      const seen = watch(page, BASE);
      await page.goto(`${BASE}/pitch.html`);
      await expect(page.getByRole('button', { name: 'Play the pitch' })).toBeVisible();
      for (const scene of SCENES) {
        await page.getByRole('button', { name: `Scene ${scene.number}: ${scene.title}` }).click();
        await expect(heading(page)).toHaveText(`${scene.number}. ${scene.title}`);
        await settled(page);
        await expect(page.locator('section[role="region"]')).toHaveAttribute('aria-labelledby', 'scene-title');
        for (const c of scene.criteria) await expect(page.locator('.criteria')).toContainText(c);
        if (scene.simulated) await expect(page.locator('.scene')).toContainText('Simulated');
        await expect(page.locator('.scene')).not.toContainText(/calling from/i);
        await expect(page.getByRole('button', { name: `Scene ${scene.number}: ${scene.title}` })).toHaveAttribute('aria-current', 'step');
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), `scene ${scene.number} scrolls sideways`).toBe(true);
        await expect(page.locator('h1')).toHaveCount(1);
      }
      expect(seen.sim.length).toBeLessThanOrEqual(8);
      expect(seen.external).toEqual([]);
      expect(seen.errors).toEqual([]);
    });

    test('scenes 3 to 7 and 9 to 11 show the real engine output and the real facts', async ({ page }) => {
      await page.goto(`${BASE}/pitch.html`);
      const go = async (n: number): Promise<void> => {
        const s = SCENES[n - 1];
        if (s === undefined) throw new Error('scene');
        await page.getByRole('button', { name: `Scene ${n}: ${s.title}` }).click();
        await settled(page);
      };
      const scene = page.locator('.scene');
      await go(3);
      await expect(scene).toContainText('Held for you');
      await expect(scene).toContainText('Maria from Peachtree Family Clinic');
      await expect(scene.locator('svg.cord')).toHaveCount(1);
      await go(4);
      await expect(scene).toContainText('Blocked');
      await expect(scene).toContainText('Decoy mode: would engage');
      await expect(scene).toContainText('Report ready, tap to file');
      await expect(scene.locator('ol.stall-preview li')).toHaveCount(3);
      await go(5);
      await expect(scene).toContainText('Voicemail');
      await expect(scene).toContainText('No access code was given.');
      await expect(scene).toContainText('Connected');
      await expect(scene).toContainText('did not know the family phrase');
      await expect(scene.getByRole('button', { name: 'See the real grandson answer it' })).toHaveCount(0);
      if (size.width === 1280) {
        // The family phrase reason in the third column is above the sticky controls, so it is seen without scrolling.
        const seen5 = await page.evaluate(() => {
          const li = Array.from(document.querySelectorAll('.scene .verdict li')).find((e) => (e.textContent ?? '').includes('did not know the family phrase')) as Element;
          return li.getBoundingClientRect().bottom <= (document.querySelector('.controls') as Element).getBoundingClientRect().top;
        });
        expect(seen5, 'the leaked code reason is visible at 1280 by 720').toBe(true);
      }
      await go(6);
      await expect(scene).toContainText('Connected');
      await expect(scene).not.toContainText('Held for you');
      await expect(scene).toContainText('Live guard warning');
      await expect(scene.getByRole('button', { name: 'End the call' })).toBeVisible();
      await expect(scene.getByRole('button', { name: 'I know this caller' })).toBeVisible();
      for (const b of [scene.getByRole('button', { name: 'End the call' }), scene.getByRole('button', { name: 'I know this caller' })]) {
        expect((await b.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
      }
      await scene.getByRole('button', { name: 'End the call' }).click();
      await expect(scene.locator('.guard-msg')).toContainText('Nothing was placed here');
      await go(7);
      await expect(scene).toContainText('Red flags found');
      await expect(scene.locator('code', { hasText: 'bit.ly' })).toBeVisible();
      await expect(scene.locator('a')).toHaveCount(0);
      await go(9);
      await expect(scene).toContainText('Real callers blocked');
      await expect(scene).toContainText('Real callers warned in total (target 0)');
      await expect(scene).toContainText('Scam mid-call asks missed');
      await go(10);
      await expect(scene).toContainText('Requirement');
      await expect(scene).toContainText('property test assertions');
      await go(11);
      await expect(scene).toContainText('Not yet tested on a real phone');
      await expect(scene).toContainText('Number, please?');
      await expect(scene.locator('li.idea')).toContainText('Idea, not built:');
      await expect(scene.locator('li.idea')).toContainText('Ghost Operator uses no Ring or Amazon data today.');
      await expect(scene.locator('li.idea a, li.idea img, li.idea svg')).toHaveCount(0);
      if (size.width === 1280) {
        const fits = await page.evaluate(() => (document.querySelector('.scene') as Element).getBoundingClientRect().bottom <= (document.querySelector('.controls') as Element).getBoundingClientRect().top);
        expect(fits, 'scene 11 fits above the controls at 1280 by 720').toBe(true);
      }
      await expect(scene.getByRole('link', { name: 'Try the simulator' })).toHaveAttribute('href', '/simulator.html');
      await expect(scene.getByRole('link', { name: 'Open the demo desk' })).toHaveAttribute('href', '/owner.html?demo=1');
      await expect(scene.getByRole('link', { name: 'GitHub' })).toHaveAttribute('href', /^https:\/\/github\.com\//);
    });

    test('Next, Back, the arrow keys and Space work, and every control is at least 44 by 44 px', async ({ page }) => {
      await page.goto(`${BASE}/pitch.html`);
      await page.getByRole('button', { name: 'Next', exact: true }).click();
      await expect(heading(page)).toHaveText('1. The problem');
      await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await page.keyboard.press('ArrowRight');
      await expect(heading(page)).toHaveText('2. The idea in one line');
      await page.keyboard.press('ArrowLeft');
      await expect(heading(page)).toHaveText('1. The problem');
      await page.keyboard.press('Space');
      await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
      await page.keyboard.press('Space');
      await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
      await page.getByRole('button', { name: 'Back', exact: true }).click();
      await expect(heading(page)).toHaveText('1. The problem');
      const boxes = await page.locator('nav.controls button').evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return [e.textContent, Math.round(r.width), Math.round(r.height)]; }));
      expect(boxes.length).toBe(4 + SCENES.length);
      for (const [label, w, h] of boxes) {
        expect(Number(w), String(label)).toBeGreaterThanOrEqual(44);
        expect(Number(h), String(label)).toBeGreaterThanOrEqual(44);
      }
      await page.keyboard.press('Tab');
      const ring = await page.evaluate(() => { const el = document.activeElement as HTMLElement; return { w: parseFloat(getComputedStyle(el).outlineWidth), s: getComputedStyle(el).outlineStyle }; });
      expect(ring.s).not.toBe('none');
      expect(ring.w).toBeGreaterThanOrEqual(2);
    });

    // The fixed bar is only for small screens; the wide layout keeps its sticky bar.
    if (size.width <= 700) test('P3: Back, Play and Next stay in view while a long scene is scrolled, and never cover its content', async ({ page }) => {
      await page.goto(`http://localhost:${PITCH_CONTROLS_PORT}/pitch.html`);
      await page.getByRole('button', { name: /^Scene 6:/ }).click();
      await expect(page.locator('.scene')).toBeVisible();
      await expect(page.locator('.loading')).toHaveCount(0);
      const tall = await page.evaluate(() => document.documentElement.scrollHeight);
      expect(tall, 'scene 6 is several screens tall at this width').toBeGreaterThan(size.height * 2);
      const inView = async (): Promise<boolean[]> => page.evaluate((vh) => ['c-back', 'c-play', 'c-next'].map((id) => { const r = (document.getElementById(id) as HTMLElement).getBoundingClientRect(); return r.top >= 0 && r.bottom <= vh; }), size.height);
      for (const y of [0, 600, 1500, 1000000]) {
        await page.evaluate((yy) => window.scrollTo(0, yy), y);
        expect(await inView(), 'controls in view at scroll ' + y).toEqual([true, true, true]);
      }
      const gap = await page.evaluate(() => (document.getElementById('c-back') as HTMLElement).closest('.control-row')!.getBoundingClientRect().top - (document.getElementById('stage') as HTMLElement).getBoundingClientRect().bottom);
      expect(gap, 'the end of the scene is not covered by the bar').toBeGreaterThanOrEqual(0);
    });
    test('when the simulator does not answer the scene says so, offers the simulator, and shows nothing canned', async ({ page }) => {
      await page.route('**/api/sim/**', (route) => route.abort());
      await page.goto(`${BASE}/pitch.html`);
      await page.getByRole('button', { name: 'Scene 4: A scam call' }).click();
      const scene = page.locator('.scene');
      await expect(scene).toContainText('The simulator did not answer, so this scene cannot be shown.');
      await expect(scene.getByRole('link', { name: 'Open the simulator' })).toHaveAttribute('href', '/simulator.html');
      for (const word of ['Blocked', 'Decoy mode', 'Report ready']) await expect(scene).not.toContainText(word);
    });
  });

  test.describe(`pitch page with reduced motion at ${size.name}px wide`, () => {
    test.use({ viewport: { width: size.width, height: size.height }, reducedMotion: 'reduce' });

    test('nothing moves or advances by itself, and scenes change only on a press', async ({ page }) => {
      const seen = watch(page, BASE);
      await page.clock.install({ time: new Date('2026-12-01T10:00:00Z') });
      await page.goto(`${BASE}/pitch.html`);
      await page.clock.pauseAt(new Date('2026-12-01T10:00:05Z'));
      await expect(page.locator('#poster-play')).toHaveText('Start the pitch');
      await expect(page.locator('.poster')).toContainText('Reduced motion is on');
      await page.locator('#poster-play').click();
      await expect(heading(page)).toHaveText('1. The problem');
      await expect(page.locator('#c-play')).toBeHidden();
      await expect(page.locator('#reduced-note')).toBeVisible();
      await page.clock.runFor(TOTAL_MS);
      await expect(heading(page)).toHaveText('1. The problem');
      // Every piece is shown at once, and no animation or transition runs.
      const motion = await page.evaluate(() => {
        const all = Array.from(document.querySelectorAll('.pitch *'));
        return all.filter((e) => { const cs = getComputedStyle(e); return cs.animationName !== 'none' || parseFloat(cs.transitionDuration) > 0; }).length;
      });
      expect(motion).toBe(0);
      expect(await page.locator('.cue:not(.on)').count()).toBe(0);
      await page.getByRole('button', { name: 'Next', exact: true }).click();
      await expect(heading(page)).toHaveText('2. The idea in one line');
      await page.clock.runFor(TOTAL_MS);
      await expect(heading(page)).toHaveText('2. The idea in one line');
      expect(seen.errors).toEqual([]);
    });
  });
}

test('the home page and the simulator link to the pitch', async ({ page }) => {
  const base = `http://localhost:${PITCH_WIDE_PORT}`;
  await page.goto(`${base}/`);
  await expect(page.getByRole('link', { name: 'Watch the 2 minute pitch' })).toHaveAttribute('href', '/pitch.html');
  await page.goto(`${base}/simulator.html`);
  await expect(page.getByRole('link', { name: 'Watch the 2 minute pitch' })).toHaveAttribute('href', '/pitch.html');
});
