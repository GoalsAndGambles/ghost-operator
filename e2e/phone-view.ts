// The simulator shows the call screen instead of the detailed panels at phone widths. Specs that look
// at the detailed panels call this after playing a call, so they see the same page at any width.
import type { Page } from '@playwright/test';

export async function showDetailed(page: Page): Promise<void> {
  const toggle = page.locator('#view-toggle');
  // The result arrives from the server a moment after the click, so wait for the toggle (a failed call has none).
  await toggle.waitFor({ state: 'visible', timeout: 10_000 }).catch(() => undefined);
  if ((await toggle.count()) > 0 && ((await toggle.textContent()) ?? '').includes('Detailed view')) {
    await toggle.click();
  }
}

export async function showPhone(page: Page): Promise<void> {
  const toggle = page.locator('#view-toggle');
  await toggle.waitFor({ state: 'visible' });
  if (((await toggle.textContent()) ?? '').includes('Phone view')) await toggle.click();
}
