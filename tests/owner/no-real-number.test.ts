import { execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// A real person's phone number from a screenshot was once copied into examples. It must never be published.
// The needle is built from pieces so this file does not contain it.
const NEEDLES = ['9083' + '548', '908-3' + '548', 'HAMIL' + 'TON'];

function repoFiles(): string[] {
  const out = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return out.split('\0').filter((f) => f !== '');
}

describe('no real phone number in the repository', () => {
  it('none of the files git tracks or would track holds the real number or the name from that call', () => {
    const hits: string[] = [];
    for (const file of repoFiles()) {
      let size = 0;
      try {
        size = statSync(file).size;
      } catch {
        continue; // deleted in the working tree
      }
      if (size > 5 * 1024 * 1024) continue;
      const text = readFileSync(file, 'latin1');
      for (const needle of NEEDLES) if (text.includes(needle)) hits.push(file + ' has ' + needle.length + ' character needle ' + NEEDLES.indexOf(needle));
    }
    expect(hits).toEqual([]);
  });
});
