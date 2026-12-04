// @vitest-environment jsdom
// Requirement 46.1: the display pass never rewrites text in an editable region.
import { beforeEach, describe, expect, it, vi } from 'vitest';

async function runPass(html: string): Promise<void> {
  document.body.innerHTML = html;
  vi.resetModules();
  await import('../../src/web/shared/phone-display.js');
}

beforeEach(() => {
  document.body.innerHTML = '';
});

describe('phone display pass and editable regions', () => {
  it('leaves a +1 number inside a contenteditable div raw and formats one outside it', async () => {
    await runPass('<div id="edit" contenteditable="true">Call +14045550155 <b id="deep">+14045550166</b></div><p id="out">Call +14045550177</p>');
    expect(document.getElementById('edit')?.textContent).toBe('Call +14045550155 +14045550166');
    expect(document.querySelectorAll('#edit .phone-num')).toHaveLength(0);
    expect(document.querySelector('#out .phone-num')?.textContent).toBe('(404) 555-0177');
  });

  it('treats an empty contenteditable attribute as editable and contenteditable=false as not', async () => {
    await runPass('<div id="a" contenteditable>+14045550155</div><div contenteditable="true"><p id="off" contenteditable="false">+14045550166</p></div><div id="b" contenteditable="false">+14045550177</div>');
    expect(document.getElementById('a')?.textContent).toBe('+14045550155');
    // A nested contenteditable=false is not editable in HTML, so it is formatted.
    expect(document.querySelector('#off .phone-num')?.textContent).toBe('(404) 555-0166');
    expect(document.querySelector('#b .phone-num')?.textContent).toBe('(404) 555-0177');
  });

  it('skips editable text that is added later', async () => {
    await runPass('<div id="edit" contenteditable="true"></div><div id="out"></div>');
    document.getElementById('edit')?.append('+14045550155');
    document.getElementById('out')?.append('+14045550166');
    await vi.waitFor(() => expect(document.querySelector('#out .phone-num')).not.toBeNull());
    expect(document.getElementById('edit')?.textContent).toBe('+14045550155');
    expect(document.querySelectorAll('#edit .phone-num')).toHaveLength(0);
  });
});
