// The gate fails when the pitch page numbers are stale (Requirement 26.11). The facts file is rebuilt
// from the repo here and compared with the committed copy. To fix a failure run: npm run pitch-facts
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildFacts } from '../../scripts/pitch-facts-logic.mjs';
import { readRepoInputs, FACTS_FILE } from '../../scripts/pitch-facts.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

describe('src/web/pitch/facts.json is up to date', () => {
  const built = buildFacts(readRepoInputs(ROOT));

  it('equals the facts built from the repo right now', () => {
    const onDisk = JSON.parse(readFileSync(FACTS_FILE, 'utf8')) as unknown;
    expect(onDisk, 'facts.json is stale. Run: npm run pitch-facts').toEqual(JSON.parse(JSON.stringify(built)));
  });

  it('reads the real files: requirements, tasks, steering, hooks, agents and MCP tools are all found', () => {
    expect(built.kiro.requirements.count).toBeGreaterThanOrEqual(26);
    expect(built.kiro.tasks.total).toBeGreaterThan(20);
    expect(built.kiro.steering.count).toBeGreaterThanOrEqual(5);
    expect(built.kiro.hooks.ideCount).toBeGreaterThanOrEqual(4);
    expect(built.kiro.agents.length).toBeGreaterThanOrEqual(3);
    expect(built.kiro.mcpTools.length).toBeGreaterThanOrEqual(4);
    expect(built.kiro.tests.testFiles).toBeGreaterThan(50);
    expect(built.kiro.propertyCaught).not.toBeNull();
    expect(built.problem.length).toBeGreaterThanOrEqual(2);
    expect(built.notDone.notOnRealPhone.length).toBeGreaterThanOrEqual(4);
  });
});
