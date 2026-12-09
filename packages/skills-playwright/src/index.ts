import { fileURLToPath } from 'node:url';

/** Folder of the built-in Playwright skills (shipped as .md files next to dist/). */
export function playwrightSkillsDir(): string {
  return fileURLToPath(new URL('../skills/', import.meta.url));
}
