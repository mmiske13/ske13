import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { paths } from './paths.js';
import { SEVERITIES, type ProjectConfig, type ReviewSettings } from './types.js';

export const DEFAULT_REVIEW: ReviewSettings = {
  enabled: true,
  provider: 'claude',
  model: 'claude-opus-5-5',
  effort: 'high',
  failOn: 'major',
  maxDiffChars: 120_000,
};

export class ConfigError extends Error {
  override name = 'ConfigError';
}

export async function readJson<T>(file: string): Promise<T | undefined> {
  try {
    return JSON.parse(await readFile(file, 'utf8')) as T;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw err;
  }
}

export async function writeJson(file: string, data: unknown, mode?: number): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify(data, null, 2) + '\n', mode === undefined ? 'utf8' : { encoding: 'utf8', mode });
}

export function validateConfig(raw: unknown, file: string): ProjectConfig {
  const c = raw as Partial<ProjectConfig>;
  const fail = (msg: string): never => {
    throw new ConfigError(`${file}: ${msg}`);
  };
  if (!c || typeof c !== 'object') fail('not an object');
  if (c.version !== 1) fail(`unsupported version ${String(c.version)}`);
  if (!c.root || !c.name) fail('missing root or name');
  if (!Array.isArray(c.gates)) fail('gates must be an array');
  for (const g of c.gates ?? []) {
    if (!g.name || !g.command) fail('every gate needs a name and a command');
  }
  const review = { ...DEFAULT_REVIEW, ...(c.review ?? {}) };
  if (!SEVERITIES.includes(review.failOn)) fail(`review.failOn must be one of ${SEVERITIES.join(', ')}`);
  return {
    version: 1,
    name: c.name!,
    root: c.root!,
    mode: 'personal',
    rulePack: c.rulePack ?? 'angular',
    base: c.base,
    gates: c.gates!,
    review,
    context: c.context ?? {},
  };
}

export async function loadProjectConfig(root: string): Promise<ProjectConfig | undefined> {
  const file = paths.projectConfig(root);
  const raw = await readJson<unknown>(file);
  return raw === undefined ? undefined : validateConfig(raw, file);
}

export async function saveProjectConfig(config: ProjectConfig): Promise<string> {
  const file = paths.projectConfig(config.root);
  await writeJson(file, config);
  return file;
}

async function readText(file: string): Promise<string> {
  try {
    return await readFile(file, 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return '';
    throw err;
  }
}

/** Personal global rules for the rule pack + project-specific rules, both stored in ~/.ske13. */
export async function loadRules(config: ProjectConfig, packRules: string): Promise<string> {
  const globalRules = await readText(paths.globalRules(config.rulePack));
  const projectRules = await readText(paths.projectRules(config.root));
  return [
    // Personal copy wins over the built-in pack once the user has one.
    globalRules.trim() || packRules.trim(),
    projectRules.trim() ? `## Project-specific rules\n\n${projectRules.trim()}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');
}
