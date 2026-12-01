// Pure logic for the pitch page facts (Requirement 26.7 and 26.11). File contents in, one facts
// object out. No file reads, no clock, no dependencies. scripts/pitch-facts.mjs reads the repo and
// writes the JSON the page loads; tests/scripts/pitch-facts-fresh.test.ts fails when that JSON is stale.
//
// Nothing here is typed in by hand as a number. Counts are counted, excerpts are cut from the files,
// and a problem number is shown only when a repo document states it with its source name.

const PHONE = 'not yet tested on a real phone';

// The numbers scene 1 may show. Each one is captured from a repo document, and is dropped when the
// document no longer states it or no longer names its source.
export const PROBLEM_CLAIMS = [
  {
    doc: 'README.md', key: 'readmeMd',
    re: /(About [\d.]+ to [\d.]+ billion) robocalls hit US phones every month/,
    what: 'robocalls hit US phones every month', sources: ['PIRG', 'ConsumerAffairs'],
  },
  {
    doc: 'README.md', key: 'readmeMd',
    re: /lost (about \$[\d,]+) on average/,
    what: 'average loss for people who lost money to a phone scam in early 2026', sources: ['PIRG', 'ConsumerAffairs'],
  },
  {
    doc: 'docs/SCAM-TACTICS.md', key: 'scamTacticsMd',
    re: /FTC (about \$\d+B) in 2025/,
    what: 'in record losses in 2025', sources: ['FTC, Jun 2026'],
  },
  {
    doc: 'docs/SCAM-TACTICS.md', key: 'scamTacticsMd',
    re: /imposter scams (\$[\d.]+B)/,
    what: 'in imposter scam losses in 2025', sources: ['FTC, Jun 2026'],
  },
];

// Which requirement criterion, steering rule and hook the page quotes.
export const EARS_PICK = { requirement: 23, criterion: 6 };
export const STEERING_PICK = { file: 'grounding.md', rule: 7 };
export const HOOK_PICK = 'gate-before-done.json';

function lf(text) {
  return String(text).replace(/\r\n/g, '\n');
}

function problemNumbers(inputs) {
  const out = [];
  for (const c of PROBLEM_CLAIMS) {
    const doc = lf(inputs[c.key]);
    const m = c.re.exec(doc);
    if (m === null || m[1] === undefined) continue;
    if (!c.sources.every((s) => doc.includes('[' + s + ']'))) continue;
    out.push({ value: m[1], what: c.what, sources: [...c.sources], doc: c.doc });
  }
  return out;
}

function requirementsFacts(md) {
  const text = lf(md);
  const count = (text.match(/^## Requirement \d+:/gm) ?? []).length;
  const start = text.search(new RegExp('^## Requirement ' + EARS_PICK.requirement + ':', 'm'));
  if (start < 0) throw new Error('Requirement ' + EARS_PICK.requirement + ' not found in requirements.md');
  const rest = text.slice(start + 3);
  const next = rest.search(/^## /m);
  const section = next < 0 ? rest : rest.slice(0, next);
  const line = new RegExp('^' + EARS_PICK.criterion + '\\. (.+)$', 'm').exec(section);
  if (line === null || line[1] === undefined) throw new Error('Criterion ' + EARS_PICK.requirement + '.' + EARS_PICK.criterion + ' not found');
  return { count, ears: { id: EARS_PICK.requirement + '.' + EARS_PICK.criterion, text: line[1].trim() } };
}

function tasksFacts(md) {
  const lines = lf(md).split('\n');
  let done = 0, total = 0, subDone = 0, subTotal = 0;
  for (const l of lines) {
    const top = /^- \[([ x])\] /.exec(l);
    if (top !== null) { total += 1; if (top[1] === 'x') done += 1; continue; }
    const sub = /^\s+- \[([ x])\] /.exec(l);
    if (sub !== null) { subTotal += 1; if (sub[1] === 'x') subDone += 1; }
  }
  return { done, total, subDone, subTotal };
}

function steeringFacts(files) {
  const list = files.map((f) => {
    const t = lf(f.text);
    const fm = /^---\n([\s\S]*?)\n---/.exec(t);
    const inc = fm === null ? null : /inclusion:\s*(\S+)/.exec(fm[1] ?? '');
    return { name: f.name, inclusion: inc?.[1] ?? 'always' };
  });
  const src = files.find((f) => f.name === STEERING_PICK.file);
  if (src === undefined) throw new Error('Steering file ' + STEERING_PICK.file + ' not found (grounding rule)');
  const rule = new RegExp('^' + STEERING_PICK.rule + '\\. (.+)$', 'm').exec(lf(src.text));
  if (rule === null || rule[1] === undefined) throw new Error('Steering rule ' + STEERING_PICK.rule + ' not found in ' + STEERING_PICK.file);
  return { count: list.length, files: list, excerpt: { file: STEERING_PICK.file, text: rule[1].trim() } };
}

function hooksFacts(hookFiles, agents) {
  let ideCount = 0;
  for (const f of hookFiles) ideCount += (JSON.parse(lf(f.text)).hooks ?? []).length;
  let agentHookCount = 0;
  for (const a of agents) agentHookCount += (JSON.parse(lf(a.text)).hooks ?? []).length;
  const pick = hookFiles.find((f) => f.name === HOOK_PICK);
  if (pick === undefined) throw new Error('Hook file ' + HOOK_PICK + ' not found (gate-before-done)');
  const h = (JSON.parse(lf(pick.text)).hooks ?? [])[0];
  if (h === undefined) throw new Error('No hook inside ' + HOOK_PICK);
  const lines = ['name: ' + h.name, 'trigger: ' + h.trigger];
  if (typeof h.matcher === 'string') lines.push('matcher: ' + h.matcher);
  const does = h.action?.prompt ?? h.action?.command;
  if (typeof does === 'string') lines.push('does: ' + does);
  return { ideCount, agentHookCount, excerpt: { file: HOOK_PICK, lines } };
}

function agentsFacts(agents) {
  return agents.map((a) => {
    const j = JSON.parse(lf(a.text));
    return { name: String(j.name), description: String(j.description ?? '') };
  });
}

function mcpTools(source) {
  return [...lf(source).matchAll(/registerTool\(\s*'([a-z_]+)'/g)].map((m) => m[1]);
}

function testFacts(files) {
  const tests = files.filter((f) => /\.test\.ts$/.test(f.path));
  let propertyAsserts = 0;
  for (const f of tests) propertyAsserts += (f.text.match(/\bfc\.assert\(/g) ?? []).length;
  return { testFiles: tests.length, propertyAsserts };
}

function bugfixFacts(bugfixes) {
  const sorted = [...bugfixes].sort((a, b) => a.dir.localeCompare(b.dir));
  let caught = null;
  for (const b of sorted) {
    const text = lf(b.text);
    const m = /The property test "([^"]+)" in `([^`]+)` failed/.exec(text);
    if (m === null) continue;
    const t = /^# Bugfix: (.+)$/m.exec(text);
    const raw = t?.[1]?.trim() ?? b.dir;
    caught = { dir: b.dir, title: raw.charAt(0).toUpperCase() + raw.slice(1), test: m[1], file: m[2] };
    break;
  }
  return { count: sorted.length, caught };
}

function notOnRealPhone(readme) {
  const out = [];
  for (const line of lf(readme).split('\n')) {
    if (!line.includes(PHONE)) continue;
    const bolds = [...line.matchAll(/\*\*(.+?)\*\*/g)].map((m) => m[1] ?? '');
    const first = bolds[0];
    if (first === undefined) continue;
    let name;
    if (first.includes(PHONE)) {
      name = first;
    } else {
      const at = bolds.findIndex((b) => b.includes(PHONE));
      name = at > 0 ? bolds[at - 1] : undefined;
    }
    if (name === undefined) continue;
    name = name.replace(/\s*\([^)]*not yet tested on a real phone[^)]*\)/, '').split(':')[0].replace(/[.\s]+$/, '').trim();
    if (name !== '' && !out.includes(name)) out.push(name);
  }
  return out;
}

function notBuilt(readme) {
  const lines = lf(readme).split('\n');
  const at = lines.findIndex((l) => l.trim() === '**Not built yet:**');
  if (at < 0) return [];
  const out = [];
  for (let i = at + 1; i < lines.length; i++) {
    const l = lines[i] ?? '';
    if (!l.startsWith('- ')) break;
    out.push(l.slice(2).trim());
  }
  return out;
}

function nextParagraph(readme) {
  const lines = lf(readme).split('\n');
  const at = lines.findIndex((l) => /^## What's next\s*$/.test(l));
  if (at < 0) return '';
  const out = [];
  for (let i = at + 1; i < lines.length; i++) {
    const l = lines[i] ?? '';
    if (l.trim() === '' || l.startsWith('#')) { if (out.length > 0) break; else continue; }
    out.push(l.trim());
  }
  return out.join(' ');
}

function deskTabs(source) {
  const t = lf(source);
  const start = t.indexOf('const TABS');
  if (start < 0) return [];
  const end = t.indexOf('];', start);
  return [...t.slice(start, end < 0 ? undefined : end).matchAll(/label:\s*'([^']+)'/g)].map((m) => m[1]);
}

function githubUrl(packageJson) {
  const j = JSON.parse(lf(packageJson));
  const url = typeof j.repository === 'string' ? j.repository : j.repository?.url;
  if (typeof url !== 'string') throw new Error('package.json has no repository url');
  return url.replace(/\.git$/, '');
}

export function buildFacts(inputs) {
  const bug = bugfixFacts(inputs.bugfixes);
  return {
    generatedBy: 'scripts/pitch-facts.mjs (npm run pitch-facts). Do not edit by hand.',
    problem: problemNumbers(inputs),
    kiro: {
      requirements: requirementsFacts(inputs.requirementsMd),
      tasks: tasksFacts(inputs.tasksMd),
      steering: steeringFacts(inputs.steering),
      hooks: hooksFacts(inputs.hooks, inputs.agents),
      agents: agentsFacts(inputs.agents),
      mcpTools: mcpTools(inputs.mcpSource),
      tests: testFacts(inputs.testFiles),
      bugfixSpecs: bug.count,
      propertyCaught: bug.caught,
    },
    notDone: {
      notOnRealPhone: notOnRealPhone(inputs.readmeMd),
      notBuilt: notBuilt(inputs.readmeMd),
      noRealCall: lf(inputs.readmeMd).includes('No real call has been made.') ? 'No real call has been made.' : null,
      next: nextParagraph(inputs.readmeMd),
    },
    desk: { tabs: deskTabs(inputs.ownerSource) },
    github: githubUrl(inputs.packageJson),
    eval: inputs.evalResults,
  };
}
