import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const attrs = readFileSync('.gitattributes', 'utf8');

describe('.gitattributes (a fresh Windows clone must get LF text files)', () => {
  it('keeps text files LF', () => {
    expect(attrs).toMatch(/^\* text=auto eol=lf\r?$/m);
  });

  it('marks the binary types the repo ships as binary', () => {
    for (const ext of ['png', 'ico']) expect(attrs, ext).toMatch(new RegExp('^\\*\\.' + ext + ' binary\\r?$', 'm'));
  });
});
