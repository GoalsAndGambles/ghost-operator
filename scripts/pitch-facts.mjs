// Writes src/web/pitch/facts.json from the repo (Requirement 26.11). No dependencies.
// Run: npm run pitch-facts   (after npm run eval, which writes evals/results.json)
// The decisions about what a fact is live in scripts/pitch-facts-logic.mjs.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildFacts } from './pitch-facts-logic.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
export const ROOT = resolve(HERE, '..');
export const FACTS_FILE = join(ROOT, 'src', 'web', 'pitch', 'facts.json');

function read(root, rel) {
  return readFileSync(join(root, rel), 'utf8');
}

function filesIn(root, rel, ext) {
  const dir = join(root, rel);
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => f.endsWith(ext)).sort().map((name) => ({ name, text: read(root, rel + '/' + name) }));
}

function walk(root, rel, out) {
  for (const e of readdirSync(join(root, rel), { withFileTypes: true })) {
    const p = rel + '/' + e.name;
    if (e.isDirectory()) walk(root, p, out);
    else if (e.name.endsWith('.ts')) out.push({ path: p, text: read(root, p) });
  }
  return out;
}

export function readRepoInputs(root = ROOT) {
  const specs = join(root, '.kiro', 'specs');
  const bugfixes = existsSync(specs)
    ? readdirSync(specs, { withFileTypes: true })
        .filter((e) => e.isDirectory() && e.name.startsWith('bugfix-'))
        .map((e) => ({ dir: e.name, text: read(root, '.kiro/specs/' + e.name + '/bugfix.md') }))
    : [];
  return {
    requirementsMd: read(root, '.kiro/specs/ghost-operator/requirements.md'),
    tasksMd: read(root, '.kiro/specs/ghost-operator/tasks.md'),
    readmeMd: read(root, 'README.md'),
    scamTacticsMd: read(root, 'docs/SCAM-TACTICS.md'),
    steering: filesIn(root, '.kiro/steering', '.md'),
    hooks: filesIn(root, '.kiro/hooks', '.json'),
    agents: filesIn(root, '.kiro/agents', '.json'),
    mcpSource: read(root, 'src/server/mcp.ts'),
    testFiles: walk(root, 'tests', []),
    bugfixes,
    ownerSource: read(root, 'src/web/owner/dashboard.ts'),
    packageJson: read(root, 'package.json'),
    evalResults: JSON.parse(read(root, 'evals/results.json')),
  };
}

const isMain = process.argv[1] !== undefined && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) {
  const facts = buildFacts(readRepoInputs());
  writeFileSync(FACTS_FILE, JSON.stringify(facts, null, 2) + '\n');
  console.log('Wrote src/web/pitch/facts.json');
}
