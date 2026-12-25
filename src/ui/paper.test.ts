import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { dabPath, PAPER_ART } from './paper';

const dir = resolve(import.meta.dirname, 'theme/paper');

describe('the paper', () => {
  it.each(Object.keys(PAPER_ART))('%s is what its shape draws (npx tsx scripts/paper.ts)', (name) => {
    expect(readFileSync(resolve(dir, name), 'utf8')).toBe(PAPER_ART[name]!());
  });

  it('ships nothing else but the grain', () => {
    expect(readdirSync(dir).sort()).toEqual([...Object.keys(PAPER_ART), 'grain.png'].sort());
  });

  it('keeps every mask small enough to travel inside the stylesheet, so a control never waits for its shape', () => {
    for (const name of Object.keys(PAPER_ART)) if (!name.startsWith('fibres')) expect(PAPER_ART[name]!().length, name).toBeLessThan(4096);
  });

  it('gives the same dab for the same seed', () => {
    expect(dabPath('a')).toBe(dabPath('a'));
    expect(dabPath('a')).not.toBe(dabPath('b'));
  });
});
