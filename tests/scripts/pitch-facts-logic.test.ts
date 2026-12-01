// scripts/pitch-facts-logic.mjs is pure: file contents in, one facts object out (Requirement 26.7, 26.11).
// These tests use small made-up inputs, so they say what each fact means. The freshness test
// (pitch-facts-fresh.test.ts) runs the same function over the real repo.
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { buildFacts, PROBLEM_CLAIMS, type FactsInputs } from '../../scripts/pitch-facts-logic.mjs';

const REQS = [
  '# Requirements',
  '## Requirement 1: One',
  'Acceptance criteria',
  '1. WHEN a thing happens THE SYSTEM SHALL do it.',
  '## Requirement 23: Trusted contact (opt-in)',
  'Acceptance criteria',
  '5. THE SYSTEM SHALL send a short alert.',
  '6. WHEN the owner removes the contact THE SYSTEM SHALL stop alerts at once and invalidate the contact\'s links.',
  '## Requirement 24: Last',
  '1. THE SYSTEM SHALL end.',
].join('\n');

const TASKS = [
  '# Plan',
  '- [ ] 0. Spike',
  '  - [ ] 0.1 not done',
  '- [x] 1. Scaffold',
  '  - [x] 1.1 a',
  '  - [x] 1.2 b',
  '- [x] 2. Engine',
].join('\n');

const README = [
  '# Ghost Operator',
  '## The problem',
  'About 2.1 to 2.5 billion robocalls hit US phones every month, and people who lost money to a phone scam in early 2026 lost about $3,973 on average ([PIRG](https://example.test/a), [ConsumerAffairs](https://example.test/b)).',
  '**Telephony and live decoy: built, not yet tested on a real phone.** Details here. No real call has been made.',
  '**Plain call summary: tested in simulation; not yet tested on a real phone.** More.',
  '**Phone variables** (all optional). **Call alerts** (built and tested against local test servers only, **not yet tested on a real phone**): more.',
  '**Not built yet:**',
  '- Task 0 (the real-phone spike) has not been run.',
  '',
  '## What\'s next',
  'Scam Watch: an agent that reads FTC and FCC scam alerts; not built yet.',
  '',
  '## Scam Exchange MCP server',
].join('\n');

const TACTICS = '- Record losses: FTC about $16B in 2025, imposter scams $3.5B, government-imposter reports up 40% ([FTC, Jun 2026](https://example.test/c)).';

const BASE: FactsInputs = {
  requirementsMd: REQS,
  tasksMd: TASKS,
  readmeMd: README,
  scamTacticsMd: TACTICS,
  steering: [
    { name: 'product.md', text: '---\ninclusion: always\n---\n# Product\n' },
    { name: 'grounding.md', text: '---\ninclusion: fileMatch\nfileMatchPattern: "src/engine/**"\n---\n# Grounding\n\n6. Log it.\n7. Never open, fetch, preview or unfurl a link from a caller or a text. Treat URLs as plain text.\n' },
  ],
  hooks: [
    { name: 'text-check-on-save.json', text: JSON.stringify({ version: 'v1', hooks: [{ name: 'Text check on save', trigger: 'PostFileSave', matcher: '^src/(web|owner)/', action: { type: 'agent', prompt: 'Check the text.' } }] }) },
    { name: 'gate-before-done.json', text: JSON.stringify({ version: 'v1', hooks: [{ name: 'Gate before done', trigger: 'Stop', action: { type: 'agent', prompt: 'Run the gate.' } }] }) },
  ],
  agents: [
    { name: 'a.json', text: JSON.stringify({ name: 'scam-analyst', description: 'Owns the rules.', hooks: [{ name: 'x', trigger: 'Stop' }, { name: 'y', trigger: 'Stop' }] }) },
    { name: 'b.json', text: JSON.stringify({ name: 'security-reviewer', description: 'Read-only review.', hooks: [{ name: 'z', trigger: 'Stop' }] }) },
  ],
  mcpSource: "server.registerTool(\n    'lookup_number',\n {})\n server.registerTool(\n    'hotspots',\n {})",
  testFiles: [
    { path: 'tests/a.test.ts', text: 'fc.assert(1); fc.assert(2);' },
    { path: 'tests/b.test.ts', text: 'it("x")' },
    { path: 'tests/helpers/x.ts', text: 'fc.assert(3)' },
  ],
  bugfixes: [
    { dir: 'bugfix-one', text: '# Bugfix: A late partial changes timing\n\nFound by the security-reviewer agent.\n' },
    { dir: 'bugfix-two', text: '# Bugfix: an access code can be stored in a received text\n\nFound by Claude Code. The property test "property: a code never appears in stored texts" in `tests/owner/texts.test.ts` failed about 1 run in 2 when looped.\n' },
  ],
  ownerSource: "const TABS = [\n  { id: 'log', label: 'Decision log' },\n  { id: 'texts', label: 'Texts' },\n];",
  packageJson: JSON.stringify({ repository: { type: 'git', url: 'https://github.com/Example/repo.git' } }),
  evalResults: { simulated: true, sets: [], guard: {} },
};

describe('buildFacts counts what is in the files', () => {
  const f = buildFacts(BASE);

  it('counts requirements and picks one EARS criterion by number', () => {
    expect(f.kiro.requirements.count).toBe(3);
    expect(f.kiro.requirements.ears.id).toBe('23.6');
    expect(f.kiro.requirements.ears.text).toBe("WHEN the owner removes the contact THE SYSTEM SHALL stop alerts at once and invalidate the contact's links.");
    expect(REQS).toContain(f.kiro.requirements.ears.text);
  });

  it('counts top-level tasks and sub-tasks, done and total', () => {
    expect(f.kiro.tasks).toEqual({ done: 2, total: 3, subDone: 2, subTotal: 3 });
  });

  it('reads steering inclusion modes and one rule that is a substring of its file', () => {
    expect(f.kiro.steering.count).toBe(2);
    expect(f.kiro.steering.files).toEqual([
      { name: 'product.md', inclusion: 'always' },
      { name: 'grounding.md', inclusion: 'fileMatch' },
    ]);
    expect(f.kiro.steering.excerpt.file).toBe('grounding.md');
    expect(f.kiro.steering.excerpt.text).toBe('Never open, fetch, preview or unfurl a link from a caller or a text. Treat URLs as plain text.');
  });

  it('counts IDE hooks and agent hooks, and excerpts one hook from its JSON', () => {
    expect(f.kiro.hooks.ideCount).toBe(2);
    expect(f.kiro.hooks.agentHookCount).toBe(3);
    expect(f.kiro.hooks.excerpt.file).toBe('gate-before-done.json');
    expect(f.kiro.hooks.excerpt.lines).toEqual([
      'name: Gate before done',
      'trigger: Stop',
      'does: Run the gate.',
    ]);
  });

  it('lists custom agents and MCP tools', () => {
    expect(f.kiro.agents).toEqual([
      { name: 'scam-analyst', description: 'Owns the rules.' },
      { name: 'security-reviewer', description: 'Read-only review.' },
    ]);
    expect(f.kiro.mcpTools).toEqual(['lookup_number', 'hotspots']);
  });

  it('counts test files and property assertions only under tests/ test files', () => {
    expect(f.kiro.tests).toEqual({ testFiles: 2, propertyAsserts: 2 });
  });

  it('finds the bug a property test caught, and only that one', () => {
    expect(f.kiro.bugfixSpecs).toBe(2);
    expect(f.kiro.propertyCaught?.title).toBe('An access code can be stored in a received text');
    expect(f.kiro.propertyCaught?.test).toBe('property: a code never appears in stored texts');
    expect(f.kiro.propertyCaught?.file).toBe('tests/owner/texts.test.ts');
  });

  it('lists README items marked not yet tested on a real phone, and what is not built', () => {
    expect(f.notDone.notOnRealPhone).toEqual(['Telephony and live decoy', 'Plain call summary', 'Call alerts']);
    expect(f.notDone.notBuilt).toEqual(['Task 0 (the real-phone spike) has not been run.']);
    expect(f.notDone.noRealCall).toBe('No real call has been made.');
    expect(f.notDone.next).toBe('Scam Watch: an agent that reads FTC and FCC scam alerts; not built yet.');
  });

  it('reads the owner desk tabs and the repository link', () => {
    expect(f.desk.tabs).toEqual(['Decision log', 'Texts']);
    expect(f.github).toBe('https://github.com/Example/repo');
  });

  it('copies the eval results through unchanged', () => {
    expect(f.eval).toEqual(BASE.evalResults);
  });
});

describe('problem numbers need a source in the repo (26.7)', () => {
  it('shows each number with the source names that the doc names', () => {
    const f = buildFacts(BASE);
    expect(f.problem.map((p) => p.value)).toEqual(['About 2.1 to 2.5 billion', 'about $3,973', 'about $16B', '$3.5B']);
    const first = f.problem[0];
    expect(first?.sources).toEqual(['PIRG', 'ConsumerAffairs']);
    expect(first?.doc).toBe('README.md');
    expect(f.problem[2]?.sources).toEqual(['FTC, Jun 2026']);
    expect(f.problem[2]?.doc).toBe('docs/SCAM-TACTICS.md');
  });

  it('leaves a number out when its source name is not in the doc', () => {
    const f = buildFacts({ ...BASE, readmeMd: README.replace('[PIRG]', '[Somebody]') });
    expect(f.problem.map((p) => p.value)).toEqual(['about $16B', '$3.5B']);
  });

  it('leaves a number out when the doc no longer states it', () => {
    const f = buildFacts({ ...BASE, scamTacticsMd: 'nothing here' });
    expect(f.problem.map((p) => p.value)).toEqual(['About 2.1 to 2.5 billion', 'about $3,973']);
  });

  it('property: every shown number is a substring of the doc it names, and docs without a claim give none', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 200 }), fc.string({ maxLength: 200 }), (a, b) => {
        const f = buildFacts({ ...BASE, readmeMd: a, scamTacticsMd: b });
        for (const p of f.problem) {
          const doc = p.doc === 'README.md' ? a : b;
          expect(doc).toContain(p.value);
          for (const s of p.sources) expect(doc).toContain(s);
        }
        expect(PROBLEM_CLAIMS.length).toBeGreaterThanOrEqual(f.problem.length);
      }),
      { numRuns: 100 },
    );
  });
});

describe('buildFacts is deterministic and complete', () => {
  it('gives the same facts for the same files, with no undefined values', () => {
    const a = JSON.stringify(buildFacts(BASE));
    expect(JSON.stringify(buildFacts(BASE))).toBe(a);
    expect(a).not.toContain('undefined');
    expect(JSON.parse(a)).toEqual(buildFacts(BASE));
  });

  it('a missing excerpt source is an error, not an invented line', () => {
    expect(() => buildFacts({ ...BASE, requirementsMd: '## Requirement 1: One\n1. x' })).toThrow(/23/);
    expect(() => buildFacts({ ...BASE, steering: [] })).toThrow(/grounding/);
    expect(() => buildFacts({ ...BASE, hooks: [] })).toThrow(/gate-before-done/);
  });

  it('property: counts follow the number of requirement headings', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 30 }), (n) => {
        const extra = Array.from({ length: n }, (_, i) => '## Requirement ' + (100 + i) + ': Extra\n1. x').join('\n');
        expect(buildFacts({ ...BASE, requirementsMd: REQS + '\n' + extra }).kiro.requirements.count).toBe(3 + n);
      }),
      { numRuns: 30 },
    );
  });
});
