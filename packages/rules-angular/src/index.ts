import { fileURLToPath } from 'node:url';

export * from './detect.js';
export * from './rules.js';

export const RULE_PACK_ID = 'angular';

/** Folder of the built-in Angular skills (shipped as .md files next to dist/). */
export function angularSkillsDir(): string {
  return fileURLToPath(new URL('../skills/', import.meta.url));
}
