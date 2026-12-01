// tasks.md must tell the truth about itself: a parent task is ticked only when every one of its sub-tasks is
// ticked (found after the family phrase run, where a failed edit left sub-tasks open under ticked parents).
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const FILE = join(__dirname, '..', '..', '.kiro', 'specs', 'ghost-operator', 'tasks.md');

interface Task { readonly id: string; readonly done: boolean; readonly subs: { id: string; done: boolean }[] }

// Pure: top-level lines "- [x] 12. Title" and sub-task lines "  - [ ] 12.3 Text".
export function parseTasks(md: string): Task[] {
  const tasks: Task[] = [];
  for (const line of md.split(/\r?\n/)) {
    const top = /^- \[( |x)\] (\d+)\. /.exec(line);
    if (top !== null) {
      tasks.push({ id: top[2] ?? '', done: top[1] === 'x', subs: [] });
      continue;
    }
    const sub = /^\s+- \[( |x)\] (\d+\.\d+) /.exec(line);
    if (sub !== null) tasks[tasks.length - 1]?.subs.push({ id: sub[2] ?? '', done: sub[1] === 'x' });
  }
  return tasks;
}

// The ids of ticked parents that still have an open sub-task.
export function inconsistent(tasks: readonly Task[]): string[] {
  return tasks.filter((t) => t.done && t.subs.some((s) => !s.done)).map((t) => t.id);
}

describe('the checker itself', () => {
  it('finds a ticked parent with an open sub-task, and nothing else', () => {
    const md = ['- [x] 1. A', '  - [x] 1.1 done', '  - [ ] 1.2 open', '- [ ] 2. B', '  - [ ] 2.1 open', '- [x] 3. C', '  - [x] 3.1 done', ''].join('\n');
    expect(inconsistent(parseTasks(md))).toEqual(['1']);
    expect(parseTasks(md).map((t) => t.subs.length)).toEqual([2, 1, 1]);
  });
  it('reads Windows line endings the same way', () => {
    expect(inconsistent(parseTasks('- [x] 1. A\r\n  - [ ] 1.1 open\r\n'))).toEqual(['1']);
  });
});

describe('.kiro/specs/ghost-operator/tasks.md', () => {
  const tasks = parseTasks(readFileSync(FILE, 'utf8'));
  it('has tasks to check', () => {
    expect(tasks.length).toBeGreaterThan(30);
  });
  it('ticks no parent task while one of its sub-tasks is open', () => {
    expect(inconsistent(tasks), 'ticked parents with open sub-tasks').toEqual([]);
  });
});
