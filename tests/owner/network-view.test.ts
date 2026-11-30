import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { renderEvidence, renderHotspots, renderRecent, type HotspotsView } from '../../src/web/owner/render-network.js';
import { buildHotspots } from '../../src/network/hotspots.js';
import { buildEvidencePack } from '../../src/network/evidence.js';
import { simulatedExchangeSeed } from '../../src/network/seed.js';

const NOW = Date.parse('2026-11-29T12:00:00Z');
const seed = simulatedExchangeSeed(NOW);

function view(simulated: boolean): HotspotsView {
  const h = buildHotspots(seed.signals, NOW);
  return { note: h.note, simulated, tables: h.tables };
}

describe('owner page hotspots view (17.1 to 17.3)', () => {
  it('shows 7 and 28 day tables with every dimension, and the traceback note', () => {
    const html = renderHotspots(view(true));
    expect(html).toContain('Last 7 days');
    expect(html).toContain('Last 28 days');
    for (const t of ['Number issued in area code', 'Carrier', 'Line type', 'Scam category', 'Hour of day', 'Caller ID failed on']) {
      expect(html).toContain(t);
    }
    expect(html).toContain('carriers, the FCC and the FTC');
    expect(html).toContain('unverified consumer reports');
  });

  it('labels demo data simulated, and does not label real data', () => {
    expect(renderHotspots(view(true))).toContain('Simulated.');
    expect(renderHotspots(view(false))).not.toContain('Simulated.');
  });

  it('never says calling from', () => {
    expect(renderHotspots(view(true)).toLowerCase()).not.toContain('calling from');
    expect(renderRecent([{ number: '+14045550301', category: 'gift cards', areaCode: '404', simulated: true }]).toLowerCase()).not.toContain('calling from');
  });

  it('property: text from the network is always escaped', () => {
    fc.assert(
      fc.property(fc.string(), (s) => {
        const html = renderRecent([{ number: '+1' + s, category: '<img src=x onerror=1>' + s, areaCode: s, simulated: false }]) +
          renderEvidence({ text: s + '<script>', filedReports: 2, installs: 2 }, false);
        expect(html).not.toContain('<img');
        expect(html).not.toContain('<script>');
      }),
    );
  });
});

describe('evidence pack on the owner page (17.4)', () => {
  const pack = buildEvidencePack('+14045550301', seed.signals, seed.reports['+14045550301'] ?? []);

  it('builds a pack for a seeded number and renders it with a copy button', () => {
    expect(pack).not.toBeNull();
    const html = renderEvidence(pack ?? { text: '', filedReports: 0, installs: 0 }, true);
    expect(html).toContain('data-copy-evidence');
    expect(html).toContain('Evidence pack for number +14045550301');
    expect(html).toContain('Simulated.');
  });

  it('lists each recent number once with an evidence button', () => {
    const r = { number: '+14045550301', category: 'gift cards', areaCode: '404', simulated: true };
    const html = renderRecent([r, r]);
    expect(html.match(/data-evidence=/g)).toHaveLength(1);
  });
});
