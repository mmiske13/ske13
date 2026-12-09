import { resolveSkills, type SkillSet } from '@ske13/core';
import { angularSkillsDir } from '@ske13/rules-angular';
import { playwrightSkillsDir } from '@ske13/skills-playwright';

/** Built-in skill folders of the installed packs, lowest precedence first. */
export function builtInSkillDirs(): string[] {
  return [playwrightSkillsDir(), angularSkillsDir()];
}

/** All skills for the current place: built-in, personal, and the project's own when it is set up. */
export function loadSkillSet(root: string | undefined, hasProject: boolean): Promise<SkillSet> {
  return resolveSkills({ builtInDirs: builtInSkillDirs(), root, hasProject });
}
