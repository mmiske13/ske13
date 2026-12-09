import { createHash } from 'node:crypto';
import { homedir } from 'node:os';
import path from 'node:path';

/** Root of all ske13 state on this machine: $SKE13_HOME or ~/.ske13 */
export function skeHome(): string {
  return process.env.SKE13_HOME ? path.resolve(process.env.SKE13_HOME) : path.join(homedir(), '.ske13');
}

/** Stable id for a project: folder name + short hash of its absolute path. */
export function projectId(root: string): string {
  const abs = path.resolve(root);
  const name = path.basename(abs).replace(/[^a-zA-Z0-9._-]/g, '_') || 'project';
  const hash = createHash('sha256').update(abs).digest('hex').slice(0, 8);
  return `${name}-${hash}`;
}

export const paths = {
  credentials: () => path.join(skeHome(), 'credentials.json'),
  globalRulesDir: () => path.join(skeHome(), 'rules'),
  globalRules: (rulePack: string) => path.join(skeHome(), 'rules', `${rulePack}.md`),
  globalSkillsDir: () => path.join(skeHome(), 'skills'),
  projectDir: (root: string) => path.join(skeHome(), 'projects', projectId(root)),
  projectConfig: (root: string) => path.join(paths.projectDir(root), 'config.json'),
  projectRules: (root: string) => path.join(paths.projectDir(root), 'rules.md'),
  projectSkillsDir: (root: string) => path.join(paths.projectDir(root), 'skills'),
  reportsDir: (root: string) => path.join(paths.projectDir(root), 'reports'),
};
