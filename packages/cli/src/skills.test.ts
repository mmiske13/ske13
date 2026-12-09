import { describe, expect, it } from 'vitest';
import { loadSkillsFromDir } from '@ske13/core';
import { builtInSkillDirs } from './skills.js';

describe('built-in skills', () => {
  it('ship as valid skill files in the packs', async () => {
    const names: string[] = [];
    for (const dir of builtInSkillDirs()) {
      const { skills, problems } = await loadSkillsFromDir(dir, 'built-in');
      expect(problems).toEqual([]);
      names.push(...skills.map((s) => s.name));
    }
    expect(names.sort()).toEqual(['ngrx', 'playwright-angular', 'playwright-e2e']);
  });
});
