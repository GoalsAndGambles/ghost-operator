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
  // The detailed view keeps the transcript, the owner card, the decoy and the report behind See the details (Requirement 45.5).
  const details = page.locator('#see-details');
  if ((await details.count()) > 0 && (await details.getAttribute('open')) === null) await details.locator('summary').click();
}

export async function showPhone(page: Page): Promise<void> {
  const toggle = page.locator('#view-toggle');
  await toggle.waitFor({ state: 'visible' });
  if (((await toggle.textContent()) ?? '').includes('Phone view')) await toggle.click();
}

// On a phone the demo desk's "Try a made-up call" block starts closed so the calls come first (Requirement 45.6). Open it.
export async function openIncoming(page: Page): Promise<void> {
  const d = page.locator('details.incoming').first();
  await d.waitFor({ state: 'attached', timeout: 10_000 }).catch(() => undefined);
  if ((await d.count()) > 0 && (await d.getAttribute('open')) === null) await d.locator('summary').click();
}
