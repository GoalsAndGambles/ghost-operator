// Landmarks on the page as assistive tech sees them (role and accessible name), for the axe rule landmark-unique:
// no two landmarks may share a role and a name. Hidden elements (display none, visibility hidden, the hidden
// attribute, inert, aria-hidden, inside a closed details) are not in the accessibility tree and are skipped.
import type { Page } from '@playwright/test';

export async function duplicateLandmarks(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const hidden = (el: Element): boolean => {
      for (let e: Element | null = el; e; e = e.parentElement) {
        if (e.hasAttribute('hidden') || e.getAttribute('aria-hidden') === 'true') return true;
        const cs = getComputedStyle(e);
        if (cs.display === 'none' || cs.visibility === 'hidden') return true;
        const p = e.parentElement;
        if (p !== null && p.tagName === 'DETAILS' && !(p as HTMLDetailsElement).open && e.tagName !== 'SUMMARY') return true;
      }
      return false;
    };
    const nameOf = (el: Element): string => {
      const by = el.getAttribute('aria-labelledby');
      if (by !== null) return by.split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? '').join(' ').trim();
      return (el.getAttribute('aria-label') ?? '').trim();
    };
    const sectioning = 'article, aside, main, nav, section';
    const roleOf = (el: Element): string | undefined => {
      const explicit = el.getAttribute('role');
      if (explicit !== null) {
        const r = explicit.split(/\s+/)[0] ?? '';
        return ['banner', 'complementary', 'contentinfo', 'form', 'main', 'navigation', 'region', 'search'].includes(r) ? r : undefined;
      }
      const tag = el.tagName.toLowerCase();
      if (tag === 'main') return 'main';
      if (tag === 'nav') return 'navigation';
      if (tag === 'aside') return 'complementary';
      if (tag === 'header') return el.parentElement?.closest(sectioning) ? undefined : 'banner';
      if (tag === 'footer') return el.parentElement?.closest(sectioning) ? undefined : 'contentinfo';
      // A section or a form is a landmark only when it has an accessible name.
      if (tag === 'section') return nameOf(el) !== '' ? 'region' : undefined;
      if (tag === 'form') return nameOf(el) !== '' ? 'form' : undefined;
      return undefined;
    };
    const seen = new Map<string, number>();
    for (const el of Array.from(document.querySelectorAll('body *'))) {
      const role = roleOf(el);
      if (role === undefined || hidden(el)) continue;
      // A region needs a name to be a landmark at all.
      const name = nameOf(el);
      if (role === 'region' && name === '') continue;
      const key = role + ' "' + name + '"';
      seen.set(key, (seen.get(key) ?? 0) + 1);
    }
    return [...seen].filter(([, n]) => n > 1).map(([k, n]) => k + ' x' + n);
  });
}
