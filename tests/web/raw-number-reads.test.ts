// @vitest-environment jsdom
// Requirement 46.2: copies and requests carry the raw +1XXXXXXXXXX number after the display pass has run.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildReport } from '../../src/report/draft.js';
import { mountReportPanel } from '../../src/web/owner/render-report.js';
import { NOW, makeCall } from '../helpers/owner-fixtures.js';

const NUMBER = '+14045550155';

afterEach(() => {
  vi.unstubAllGlobals();
});

async function displayPass(): Promise<void> {
  vi.resetModules();
  await import('../../src/web/shared/phone-display.js');
}

describe('raw numbers survive the display pass', () => {
  it('the copied report text carries the raw number while a formatted line elsewhere does not', async () => {
    const draft = buildReport(makeCall({ id: 'rn1', status: 'decided', decided: { action: 'block', at: NOW, source: 'rules' } }, { from: NUMBER, stir: 'failed' }));
    document.body.innerHTML = '<p id="plain">Caller ' + NUMBER + '</p><div id="host"></div>';
    const host = document.getElementById('host') as HTMLElement;
    mountReportPanel(host, draft, {}, { allowMarkFiled: false });
    const shown = host.querySelector('#report-text-ftc')?.textContent ?? '';
    expect(shown).toContain(NUMBER);
    const written: string[] = [];
    vi.stubGlobal('navigator', { clipboard: { writeText: (s: string) => (written.push(s), Promise.resolve()) } });
    await displayPass();
    // The pass formatted the loose line but not the report text.
    expect(document.querySelector('#plain .phone-num')?.textContent).toBe('(404) 555-0155');
    expect(host.querySelector('.phone-num')).toBeNull();
    (host.querySelector('[data-copy-report="ftc"]') as HTMLElement).click();
    expect(written).toHaveLength(1);
    expect(written[0]).toContain(NUMBER);
    expect(written[0]).not.toContain('(404) 555-0155');
    expect(written[0]).toBe(shown);
  });

  it('a request body built from a number field or a data-e164 value stays +1XXXXXXXXXX', async () => {
    document.body.innerHTML =
      '<input id="f-from" value="' + NUMBER + '"><input id="list-number" value="' + NUMBER + '">' +
      '<p>Caller <span id="seen">' + NUMBER + '</span></p>';
    await displayPass();
    const seen = document.querySelector('#seen .phone-num') as HTMLElement;
    expect(seen.textContent).toBe('(404) 555-0155');
    expect(seen.dataset['e164']).toBe(NUMBER);
    const body = JSON.stringify({
      from: (document.getElementById('f-from') as HTMLInputElement).value,
      number: (document.getElementById('list-number') as HTMLInputElement).value,
      shown: seen.dataset['e164'],
    });
    expect(JSON.parse(body)).toEqual({ from: NUMBER, number: NUMBER, shown: NUMBER });
  });
});
