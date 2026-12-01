// The pitch scenes drawn as HTML (Requirement 26.6 to 26.16). Scenes 3 to 7 are built from real
// simulator results through the simulator's own render functions, so these tests compare the page
// with what the simulator shows. Nothing is mocked except the network, and the network is not used here.
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { renderScene, renderFailure, renderLoading, renderPoster, type SceneData } from '../../src/web/pitch/render.js';
import { SCENES, CRITERIA } from '../../src/web/pitch/scenes.js';
import type { SimEntry } from '../../src/web/pitch/sim.js';
import factsJson from '../../src/web/pitch/facts.json';
import type { PitchFacts } from '../../scripts/pitch-facts-logic.mjs';
import { runSimCall, runSimText } from '../../src/server/simulator.js';
import { SIM_SCENARIOS } from '../../src/server/sim-scenarios.js';
import { renderVerdict, verdictFor } from '../../src/web/simulator/render.js';
import { SUMMARY_HEADINGS } from '../../src/owner/summary.js';
import { NOW } from '../helpers/owner-fixtures.js';
import type { EvalResultsFile } from '../../evals/results.js';

const facts = factsJson as unknown as PitchFacts;
const results = facts.eval as EvalResultsFile;

function realEntry(id: string): SimEntry {
  const s = SIM_SCENARIOS.find((x) => x.id === id);
  if (s === undefined) throw new Error('missing ' + id);
  if (s.kind === 'text' && s.text !== undefined) {
    const t = runSimText(s.text);
    if (!t.ok) throw new Error('text failed');
    return { ok: true, kind: 'text', result: JSON.parse(JSON.stringify(t.value)), scenarioText: s.text };
  }
  if (s.call === undefined) throw new Error('no call');
  return { ok: true, kind: 'call', result: JSON.parse(JSON.stringify(runSimCall(s.call, NOW, 'sim-' + id))) };
}

const IDS = ['real-sounding', 'hard-scam', 'voice-clone', 'valid-code', 'leaked-code', 'friendly-then-gift-cards', 'text-scam'];
const SIM: Record<string, SimEntry> = Object.fromEntries(IDS.map((id) => [id, realEntry(id)]));
const DATA: SceneData = { facts, sim: SIM, now: NOW };

const scene = (id: string) => {
  const s = SCENES.find((x) => x.id === id);
  if (s === undefined) throw new Error('no scene ' + id);
  return s;
};
const html = (id: string, data: SceneData = DATA) => renderScene(scene(id), data);
const text = (h: string) => h.replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ');
const call = (id: string) => {
  const e = SIM[id];
  if (e === undefined || !e.ok || e.kind !== 'call') throw new Error('not a call ' + id);
  return e.result;
};

describe('pitch accessibility fixes (axe 4.10.2 findings P1 and P2)', () => {
  it('P1: scene 5 labels its two verdict regions differently (landmark-unique)', () => {
    const labels = [...html('voice-clone').matchAll(/<section class="panel verdict[^"]*" aria-label="([^"]*)"/g)].map((m) => m[1]);
    expect(labels).toEqual(['Verdict: caller without the code', 'Verdict: caller with the code', 'Verdict: leaked code, family phrase not known']);
    expect(new Set(labels).size).toBe(labels.length);
  });

  it('scene 5 also shows the leaked code and the family phrase, with no button that does nothing', () => {
    const leaked = call('leaked-code');
    const h = html('voice-clone');
    expect(leaked.decision.action).toBe('voicemail');
    expect(h).toContain(renderVerdict(leaked, undefined, 'Verdict: leaked code, family phrase not known', false));
    expect(text(h)).toContain('Gave a valid code and asked for money, but did not know the family phrase');
    expect(text(h)).toContain('Simulated');
    expect(h).not.toContain('data-real-grandson');
    expect(h).not.toContain('See the real grandson answer it');
  });

  it('P2: the scrolling table wrapper on scene 9 can take keyboard focus and has a label (scrollable-region-focusable)', () => {
    const h = html('honest-numbers');
    const wrap = h.match(/<div class="[^"]*eval-wrap[^"]*"[^>]*>/)?.[0] ?? '';
    expect(wrap).toContain('tabindex="0"');
    expect(wrap).toMatch(/aria-label="[^"]+"/);
    expect(wrap).toContain('role="region"');
  });
});

describe('every scene', () => {
  it('is a labelled region with its title and its judging criteria', () => {
    for (const s of SCENES) {
      const h = renderScene(s, DATA);
      expect(h).toContain('role="region"');
      expect(h).toContain('aria-labelledby="scene-title"');
      expect(h).toContain('id="scene-title"');
      expect(text(h)).toContain(s.title);
      for (const c of s.criteria) expect(text(h)).toContain(c);
      for (const c of CRITERIA) if (!s.criteria.includes(c)) expect(text(h)).not.toContain('Judging criteria: ' + c);
      expect((h.match(/<h1/g) ?? []).length).toBe(0);
    }
  });

  it('says "Simulated" on every scene that shows a call, a text, the desk or the eval', () => {
    for (const s of SCENES) if (s.simulated) expect(text(renderScene(s, DATA))).toContain('Simulated');
  });

  it('never says "calling from", has no em dash, and names no outside product', () => {
    for (const s of SCENES) {
      const t = text(renderScene(s, DATA));
      expect(t).not.toMatch(/calling from/i);
      expect(t).not.toMatch(/[\u2014\u2013]/);
      expect(t).not.toMatch(/\b(Alexa|doorbell|camera|Hiya|Nomorobo)\b/);
      // Ring and Amazon may appear only in the one marked idea in scene 11 (Requirement 26.22).
      const rest = text(renderScene(s, DATA).replace(/<li class="idea">[\s\S]*?<\/li>/, ''));
      expect(rest, s.id).not.toMatch(/\b(Ring|Amazon)\b/);
    }
  });

  it('links only to this site, plus the one GitHub link on the end card', () => {
    for (const s of SCENES) {
      const h = renderScene(s, DATA);
      const hrefs = [...h.matchAll(/href="([^"]+)"/g)].map((m) => m[1] ?? '');
      for (const href of hrefs) {
        if (href.startsWith('/')) continue;
        expect(s.id).toBe('not-done');
        expect(href).toBe(facts.github);
      }
      expect(h).not.toMatch(/<(audio|video|iframe|img|script)\b/i);
    }
  });

  it('cue times fall inside the scene time', () => {
    for (const s of SCENES) {
      for (const m of renderScene(s, DATA).matchAll(/data-(?:at|hide-at)="(\d+)"/g)) {
        expect(Number(m[1])).toBeLessThan(s.durationMs);
      }
    }
  });
});

describe('scenes 3 to 7 show what the real simulator returns (26.8)', () => {
  it('3: the doctor office caller, held, with the real verdict, reasons and the caller\'s own words', () => {
    const r = call('real-sounding');
    const h = html('real-caller');
    expect(h).toContain(renderVerdict(r));
    for (const reason of r.decision.reasons) expect(h).toContain(reason.replace(/&/g, '&amp;'));
    expect(text(h)).toContain('Maria from Peachtree Family Clinic');
    expect(h).toContain('class="cord"');
    expect(text(h)).toContain(verdictFor(r).word);
  });

  it('4: the hard scam shows Blocked, the three decoy lines, and the report ready, tap to file', () => {
    const r = call('hard-scam');
    const h = html('scam-call');
    const t = text(h);
    expect(r.decision.action).toBe('block');
    expect(h).toContain(renderVerdict(r));
    for (const reason of r.decision.reasons) expect(t).toContain(reason);
    expect(t).toContain('Decoy mode: would engage');
    expect(h.match(/<li><span class="who">Decoy:/g)?.length).toBe(3);
    expect(t).toContain('Report ready, tap to file');
    expect(t).toContain('nothing is sent for you');
    expect(h).not.toMatch(/href="https?:/);
  });

  it('5: the cloned voice goes to voicemail without the code, then the caller with the code connects', () => {
    const clone = call('voice-clone');
    const valid = call('valid-code');
    const h = html('voice-clone');
    expect(clone.decision.action).toBe('voicemail');
    expect(h).toContain(renderVerdict(clone, 'voice-clone', 'Verdict: caller without the code'));
    expect(h).toContain(renderVerdict(valid, undefined, 'Verdict: caller with the code'));
    expect(text(h)).toContain('No access code was given.');
    expect(text(h)).toContain('Connected');
    expect(text(h)).toContain('Voicemail');
  });

  it('6: the guard warning with its two buttons, the connected verdict, and the plain summary in four parts', () => {
    const r = call('friendly-then-gift-cards');
    const h = html('gift-cards');
    const t = text(h);
    expect(h).toContain(renderVerdict(r));
    expect(t).toContain('Connected');
    expect(t).not.toContain('Held for you');
    expect(t).toContain('The caller said:');
    expect(t).toContain('gift cards');
    expect((h.match(/data-guard-kind="end"/g) ?? []).length).toBe(1);
    expect((h.match(/data-guard-kind="known"/g) ?? []).length).toBe(1);
    expect(t).toContain('End the call');
    expect(t).toContain('I know this caller');
    for (const heading of SUMMARY_HEADINGS) expect(t).toContain(heading);
    for (const sentence of [...r.plainSummary.found, ...r.plainSummary.did, ...r.plainSummary.should, ...r.plainSummary.next]) {
      expect(t).toContain(sentence.text.replace(/\s+/g, ' '));
    }
    expect(t).toContain('on a landline with');
  });

  it('7: the scam text shows red flags, the domain as plain text, and never links it', () => {
    const e = SIM['text-scam'];
    if (e === undefined || !e.ok || e.kind !== 'text') throw new Error('x');
    const h = html('scam-text');
    const t = text(h);
    expect(t).toContain('Red flags found');
    for (const f of e.result.review.flags) expect(t).toContain(f.text);
    for (const d of e.result.review.domains) expect(h).toContain('<code>' + d + '</code>');
    expect(t).toContain('Nothing was sent, opened or fetched.');
    expect(t).toContain('never opened');
    expect(h).not.toMatch(/<a [^>]*href="(https?:)?\/\//);
    for (const heading of SUMMARY_HEADINGS) expect(t).toContain(heading);
  });
});

describe('when the simulator does not answer (26.9)', () => {
  it('each of scenes 3 to 7 says so, links to the simulator, and shows no result text', () => {
    const down: SceneData = { ...DATA, sim: Object.fromEntries(IDS.map((id) => [id, { ok: false } as SimEntry])) };
    for (const id of ['real-caller', 'scam-call', 'voice-clone', 'gift-cards', 'scam-text']) {
      const h = html(id, down);
      const t = text(h);
      expect(t).toContain('The simulator did not answer, so this scene cannot be shown.');
      expect(h).toContain('href="/simulator.html"');
      for (const word of ['Blocked', 'Connected', 'Voicemail', 'Held for you', 'Decoy mode', 'Red flags', 'What we found', 'The caller said']) {
        expect(t).not.toContain(word);
      }
    }
    expect(renderFailure()).toContain('href="/simulator.html"');
  });

  it('while the answer is still coming the scene says it is asking, and shows no result', () => {
    const waiting: SceneData = { ...DATA, sim: {} };
    const t = text(html('scam-call', waiting));
    expect(t).toContain('Asking the simulator');
    expect(t).not.toContain('Blocked');
    expect(renderLoading()).toContain('role="status"');
  });
});

describe('scene 1: the problem (26.7)', () => {
  it('shows each sourced number with its source name under it', () => {
    const h = html('problem');
    expect(facts.problem.length).toBeGreaterThanOrEqual(2);
    for (const p of facts.problem) {
      expect(text(h)).toContain(p.value);
      expect(text(h)).toContain('Source: ' + p.sources.join(', '));
    }
  });

  it('shows no number at all when the facts hold none', () => {
    const h = html('problem', { ...DATA, facts: { ...facts, problem: [] } }).replace(/<h2[\s\S]*?<\/h2>/, '');
    expect(text(h)).not.toMatch(/\d|\$/);
  });

  it('property: every number on the scene is one of the sourced values', () => {
    fc.assert(
      fc.property(fc.subarray([...facts.problem]), (subset) => {
        const bare = html('problem', { ...DATA, facts: { ...facts, problem: subset } }).replace(/<p class="(source|what)">.*?<\/p>/g, '');
        const t = text(bare);
        const found = t.match(/\$?\d[\d,.]*( to [\d.]+)?/g) ?? [];
        const allowed = subset.map((p) => p.value).join(' ');
        // The scene number in the title ("1.") and the 2 minute label are the only other digits.
        for (const n of found) if (!allowed.includes(n.trim()) && !/^1\.?$/.test(n.trim())) throw new Error('unsourced number ' + n);
      }),
      { numRuns: 20 },
    );
  });
});

describe('scene 9: honest numbers (26.12)', () => {
  const t = text(html('honest-numbers'));

  it('shows every set with the five counts, as the eval prints them', () => {
    for (const set of results.sets) {
      expect(t).toContain(set.label);
      const r = set.runs[0];
      if (r === undefined) throw new Error('no run');
      expect(r.run).toBe('rules only');
      const row = html('honest-numbers').match(new RegExp('<tr data-set="' + set.id + '">(.*?)</tr>'))?.[1] ?? '';
      const cells = [...row.matchAll(/<t[dh][^>]*>(.*?)<\/t[dh]>/g)].map((m) => text(m[1] ?? '').trim());
      expect(cells).toEqual([set.label, String(r.realBlocked), String(r.realVoicemail), String(r.realChallenged), r.scamsCaught + ' of ' + r.scam, String(r.scamsMissed)]);
    }
    for (const label of ['Real callers blocked', 'Real callers sent to voicemail', 'Real callers challenged', 'Scams caught', 'Scams missed']) expect(t).toContain(label);
  });

  it('prints the guard lines exactly as the eval does, with the ids it missed or warned', () => {
    const g = results.guard;
    const list = (ids: readonly string[]): string => (ids.length > 0 ? ' -> ' + ids.join(', ') : '');
    expect(t).toContain('Real callers warned, existing real-caller scripts replayed as connected calls: ' + g.replayedReal.warned + ' of ' + g.replayedReal.total + list(g.replayedReal.warnedIds));
    expect(t).toContain('Real callers warned, new honest connected-call scripts: ' + g.newReal.warned + ' of ' + g.newReal.total + list(g.newReal.warnedIds));
    expect(t).toContain('Real callers warned in total (target 0): ' + (g.replayedReal.warned + g.newReal.warned) + ' of ' + (g.replayedReal.total + g.newReal.total));
    expect(t).toContain('Scam mid-call asks caught: ' + g.scamAsks.caught + ' of ' + g.scamAsks.total);
    expect(t).toContain('Scam mid-call asks missed: ' + g.scamAsks.missedIds.length + list(g.scamAsks.missedIds));
  });

  it('never hides a non-zero real-caller figure from any run', () => {
    for (const set of results.sets) {
      for (const r of set.runs) {
        const parts: [number, readonly string[], string][] = [
          [r.realBlocked, r.realBlockedIds, 'blocked'], [r.realVoicemail, r.realVoicemailIds, 'sent to voicemail'], [r.realChallenged, r.realChallengedIds, 'challenged'],
        ];
        for (const [n, ids, word] of parts) {
          if (n > 0) {
            expect(t).toContain(set.label + ', ' + r.run);
            for (const id of ids) expect(t).toContain(id);
            expect(t).toContain(word);
          }
        }
      }
    }
  });

  it('property: made-up results with a non-zero real-caller figure always show it', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 9 }), fc.constantFrom('realBlocked', 'realVoicemail', 'realChallenged'), (n, field) => {
        const set = results.sets[0];
        const run = set?.runs[1] ?? set?.runs[0];
        if (set === undefined || run === undefined) throw new Error('x');
        const ids = Array.from({ length: n }, (_, i) => 'made-up-' + i);
        const idField = field === 'realBlocked' ? 'realBlockedIds' : field === 'realVoicemail' ? 'realVoicemailIds' : 'realChallengedIds';
        const changed: EvalResultsFile = { ...results, sets: [{ ...set, runs: [set.runs[0] ?? run, { ...run, [field]: n, [idField]: ids }] }, ...results.sets.slice(1)] };
        const tt = text(html('honest-numbers', { ...DATA, facts: { ...facts, eval: changed } }));
        for (const id of ids) if (!tt.includes(id)) throw new Error('hidden ' + id);
      }),
      { numRuns: 20 },
    );
  });

  it('says the callers are simulated and no real call was used', () => {
    expect(t).toContain('Simulated');
    expect(t).toMatch(/scripted callers, not real calls/i);
  });
});

describe('scene 10: built with Kiro (26.11)', () => {
  const h = html('built-with-kiro');
  const t = text(h);
  const k = facts.kiro;

  it('shows the counts from the facts file', () => {
    expect(t).toContain(String(k.requirements.count));
    expect(t).toContain(k.tasks.done + ' of ' + k.tasks.total);
    expect(t).toContain(String(k.steering.count));
    expect(t).toContain(String(k.hooks.ideCount));
    expect(t).toContain(String(k.hooks.agentHookCount));
    for (const a of k.agents) expect(t).toContain(a.name);
    for (const m of k.mcpTools) expect(t).toContain(m);
    expect(t).toContain(String(k.tests.propertyAsserts));
    expect(t).toContain(String(k.tests.testFiles));
  });

  it('shows one real EARS requirement, one hook and one steering rule as text, and the bug a property test caught', () => {
    expect(t).toContain(k.requirements.ears.text);
    expect(t).toContain('Requirement ' + k.requirements.ears.id);
    for (const l of k.hooks.excerpt.lines) expect(t).toContain(l);
    expect(t).toContain(k.steering.excerpt.text);
    expect(t).toContain(k.steering.excerpt.file);
    expect(k.propertyCaught).not.toBeNull();
    expect(t).toContain(k.propertyCaught?.title ?? 'x');
    expect(t).toContain(k.propertyCaught?.test ?? 'x');
  });

  it('escapes the excerpts', () => {
    const hostile: PitchFacts = { ...facts, kiro: { ...k, steering: { ...k.steering, excerpt: { file: 'g.md', text: '<img src=x onerror=alert(1)>' } } } };
    const out = html('built-with-kiro', { ...DATA, facts: hostile });
    expect(out).not.toContain('<img src=x');
    expect(out).toContain('&lt;img src=x');
  });
});

describe('scene 11: what is not done, and the end card (26.13)', () => {
  const h = html('not-done');
  const t = text(h);

  it('lists every README item marked not yet tested on a real phone, and what is next', () => {
    for (const item of facts.notDone.notOnRealPhone) expect(t).toContain(item);
    for (const item of facts.notDone.notBuilt) expect(t).toContain(item);
    expect(t).toContain(facts.notDone.next);
    if (facts.notDone.noRealCall !== null) expect(t).toContain(facts.notDone.noRealCall);
    expect(t).toMatch(/not yet tested on a real phone/i);
  });

  it('ends with "Number, please?" and links to the simulator, the demo desk and GitHub', () => {
    expect(t).toContain('Number, please?');
    expect(h).toContain('href="/simulator.html"');
    expect(h).toContain('href="/owner.html?demo=1"');
    expect(h).toContain('href="' + facts.github + '"');
    expect(h).toMatch(/href="[^"]*github\.com[^"]*"[^>]*rel="noopener noreferrer"/);
  });
});

describe('the one future idea in scene 11 (26.22)', () => {
  const IDEA =
    "Idea, not built: share scam warnings with neighborhood safety networks, such as Ring's Neighbors, and run the scam network on Amazon's cloud services. Ghost Operator uses no Ring or Amazon data today.";
  const h = html('not-done');
  const li = /<li class="idea">([\s\S]*?)<\/li>/.exec(h)?.[1] ?? '';

  it('is present as a list item under what is next, with the exact words', () => {
    expect(li).not.toBe('');
    expect(text(li).trim()).toBe(IDEA);
    expect(h.indexOf('What is next')).toBeLessThan(h.indexOf('<li class="idea">'));
  });

  it('carries the words "not built" in the same list item', () => {
    expect(text(li)).toMatch(/not built/i);
    expect(text(li)).toMatch(/^Idea, not built:/);
  });

  it('is text only: no logo, link, image or partnership claim', () => {
    expect(li).not.toMatch(/<(a|img|svg|picture|video|audio)\b/i);
    expect(text(html('not-done'))).not.toMatch(/partner|in partnership|official|certified/i);
  });

  it('is the only place Ring or Amazon appears in any scene (two mentions of each, both inside that one sentence)', () => {
    const all = SCENES.map((s) => text(renderScene(s, DATA))).join(' ');
    expect(all.match(/\bRing\b/g)?.length).toBe(2); // "Ring's Neighbors" and "no Ring or Amazon data"
    expect(all.match(/\bAmazon\b/g)?.length).toBe(2);
    for (const s of SCENES) {
      if (s.id === 'not-done') continue;
      expect(text(renderScene(s, DATA)), s.id).not.toMatch(/\b(Ring|Amazon)\b/);
    }
  });

  it('is still there with the simulator down and with no sourced numbers', () => {
    const down: SceneData = { ...DATA, sim: {}, facts: { ...facts, problem: [] } };
    expect(text(html('not-done', down))).toContain(IDEA);
  });

  it('property: whatever the README says is next, the idea stays and the facts text stays escaped', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 120 }), (next) => {
        const f: PitchFacts = { ...facts, notDone: { ...facts.notDone, next } };
        const out = html('not-done', { ...DATA, facts: f });
        expect(text(out)).toContain(IDEA);
        expect(out).not.toMatch(/<script/i);
      }),
      { numRuns: 30 },
    );
  });

  it('gives scene 11 enough time to read it, inside the cap', async () => {
    const { TOTAL_MS, MAX_TOTAL_MS } = await import('../../src/web/pitch/scenes.js');
    expect(scene('not-done').durationMs).toBeGreaterThanOrEqual(12_000);
    expect(TOTAL_MS).toBeLessThanOrEqual(MAX_TOTAL_MS);
  });
});

describe('scene 8: the owner desk', () => {
  it('shows the desk tabs from the source, says Simulated, and links to the demo desk', () => {
    const h = html('owner-desk');
    for (const tab of facts.desk.tabs) expect(text(h)).toContain(tab);
    expect(text(h)).toContain('Simulated');
    expect(text(h)).toMatch(/trusted contact/i);
    expect(h).toContain('href="/owner.html?demo=1"');
  });
});

describe('scene 2 and the poster', () => {
  it('states the idea in one line and has contacts and unknown callers', () => {
    const t = text(html('idea'));
    expect(t).toContain('The switchboard operator, brought back.');
    expect(t).toMatch(/Contacts ring like always/);
    expect(t).toMatch(/unknown callers meet the operator/i);
  });

  it('the poster has a large Play button and no animation class', () => {
    const p = renderPoster(false);
    expect(p).toContain('id="poster-play"');
    expect(text(p)).toContain('Play');
    expect(p).not.toMatch(/ghost-float|lamp-blink|animation/);
    expect(text(renderPoster(true))).toMatch(/reduced motion/i);
  });
});
