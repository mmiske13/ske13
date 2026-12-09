import { execFile } from 'node:child_process';
import { cp, lstat, mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { paths } from './paths.js';

const exec = promisify(execFile);

/**
 * Skills: markdown guidance the agent loads only when a question needs it. Two layouts:
 *
 *   <name>.md               a single file
 *   <name>/SKILL.md         the Agent Skills layout, with optional reference files
 *   <name>/references/*.md  that SKILL.md links to and the agent reads on demand
 *
 * Both start with frontmatter:
 *
 *   ---
 *   name: playwright-e2e
 *   description: Writing and fixing Playwright end-to-end tests
 *   requires: ["@playwright/test|playwright"]   # ske13 extension, optional
 *   ---
 */

export type SkillSource = 'built-in' | 'personal' | 'project';

export interface Skill {
  name: string;
  description: string;
  /** npm packages the project must depend on; "a|b" matches either. Empty: always active. */
  requires: string[];
  body: string;
  source: SkillSource;
  /** Absolute path of the skill file (the .md, or the folder's SKILL.md). */
  file: string;
  /** Folder of a folder skill; undefined for a single-file skill. */
  dir?: string;
  /** Reference files of a folder skill, relative to `dir` (POSIX), SKILL.md excluded. */
  files: string[];
  /** Where `ske13 skills add` installed it from, when it did. */
  origin?: string;
}

export interface SkillWithStatus extends Skill {
  active: boolean;
  /** Why an inactive skill is off, e.g. "needs @ngrx/store". */
  reason?: string;
  /** Skills with the same name this one replaces (lower precedence). */
  overrides: SkillSource[];
}

export interface SkillProblem {
  file: string;
  problem: string;
}

export const SKILL_NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const SKILL_FILE = 'SKILL.md';
/** Reference files the agent may read: text formats only, and not too large. */
const REFERENCE_EXT = new Set(['.md', '.mdx', '.txt', '.json', '.yaml', '.yml', '.ts', '.js', '.html', '.scss', '.css']);
const MAX_REFERENCE_BYTES = 200 * 1024;
const MAX_REFERENCE_FILES = 500;
const SOURCES_FILE = '.sources.json';

export class SkillError extends Error {
  override name = 'SkillError';
}

function unquote(v: string): string {
  const t = v.trim();
  return /^(['"]).*\1$/s.test(t) ? t.slice(1, -1) : t;
}

/**
 * Reads the frontmatter subset skills use: `key: value`, quoted values, inline `[a, b]` lists,
 * block lists (`  - a`), folded/literal scalars (`>`, `|`), and nested maps (kept out of the result).
 */
export function parseFrontmatter(src: string): { fields: Record<string, string>; lists: Record<string, string[]> } {
  const fields: Record<string, string> = {};
  const lists: Record<string, string[]> = {};
  const lines = src.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i]!;
    if (!raw.trim() || raw.trim().startsWith('#') || /^\s/.test(raw)) continue; // nested lines handled by their key
    const kv = /^([A-Za-z][\w-]*):(?:\s+(.*))?$/.exec(raw);
    if (!kv) throw new SkillError(`cannot read frontmatter line "${raw.trim()}"`);
    const key = kv[1]!;
    const value = (kv[2] ?? '').replace(/\s+#.*$/, '').trim();
    const nested: string[] = [];
    while (i + 1 < lines.length && (/^\s/.test(lines[i + 1]!) || !lines[i + 1]!.trim())) nested.push(lines[++i]!);

    if (/^[>|][+-]?$/.test(value)) {
      const text = nested.map((l) => l.trim());
      fields[key] = (value.startsWith('>') ? text.filter(Boolean).join(' ') : text.join('\n')).trim();
    } else if (/^\[.*\]$/.test(value)) {
      lists[key] = value.slice(1, -1).split(',').map(unquote).filter(Boolean);
    } else if (value) {
      fields[key] = unquote(value);
    } else {
      const items = nested.map((l) => /^\s+-\s+(.*)$/.exec(l)?.[1]).filter((x): x is string => x !== undefined);
      if (items.length) lists[key] = items.map(unquote);
      // otherwise a nested map (e.g. metadata:) that skills do not need
    }
  }
  return { fields, lists };
}

/** Parses a skill's markdown. `expectedName` is the file or folder name it must match. */
export function parseSkill(
  text: string,
  file: string,
  source: SkillSource,
  expectedName: string = path.basename(file, '.md'),
): Skill {
  const m = /^﻿?---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
  if (!m) throw new SkillError('missing frontmatter (--- name / description --- at the top)');
  const { fields, lists } = parseFrontmatter(m[1]!);
  const name = fields.name ?? '';
  const description = fields.description ?? '';
  if (!SKILL_NAME.test(name)) throw new SkillError(`name "${name}" must be lowercase letters, digits and dashes`);
  if (name !== expectedName) throw new SkillError(`name "${name}" does not match "${expectedName}"`);
  if (!description) throw new SkillError('description is missing');
  const body = m[2]!.trim();
  if (!body) throw new SkillError('the skill has no text after the frontmatter');
  return {
    name,
    description,
    requires: lists.requires ?? (fields.requires ? [fields.requires] : []),
    body,
    source,
    file,
    files: [],
  };
}

/** Text reference files inside a skill folder (not following links), relative POSIX paths. */
async function listReferenceFiles(dir: string): Promise<string[]> {
  const out: string[] = [];
  const walk = async (rel: string, depth: number): Promise<void> => {
    if (depth > 4 || out.length >= MAX_REFERENCE_FILES) return;
    for (const entry of (await readdir(path.join(dir, rel), { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
      if (entry.name.startsWith('.')) continue;
      const childRel = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) await walk(childRel, depth + 1);
      else if (entry.isFile() && childRel !== SKILL_FILE && REFERENCE_EXT.has(path.extname(entry.name).toLowerCase())) {
        out.push(childRel);
      }
    }
  };
  await walk('', 0);
  return out;
}

async function readSources(dir: string): Promise<Record<string, { source: string; commit?: string; installedAt: string }>> {
  try {
    return JSON.parse(await readFile(path.join(dir, SOURCES_FILE), 'utf8'));
  } catch {
    return {};
  }
}

/** Loads every skill in a folder: `*.md` files and `<name>/SKILL.md` folders. Invalid ones are reported, not thrown. */
export async function loadSkillsFromDir(
  dir: string,
  source: SkillSource,
): Promise<{ skills: Skill[]; problems: SkillProblem[] }> {
  let entries: import('node:fs').Dirent[];
  try {
    entries = (await readdir(dir, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name));
  } catch {
    return { skills: [], problems: [] };
  }
  const origins = await readSources(dir);
  const skills: Skill[] = [];
  const problems: SkillProblem[] = [];
  for (const entry of entries) {
    if (entry.name.startsWith('.') || /^readme\.md$/i.test(entry.name)) continue;
    const full = path.join(dir, entry.name);
    try {
      if (entry.isFile() && entry.name.endsWith('.md')) {
        skills.push(parseSkill(await readFile(full, 'utf8'), full, source));
      } else if (entry.isDirectory()) {
        const file = path.join(full, SKILL_FILE);
        let text: string;
        try {
          text = await readFile(file, 'utf8');
        } catch {
          continue; // a folder without SKILL.md is not a skill
        }
        const skill = parseSkill(text, file, source, entry.name);
        skill.dir = full;
        skill.files = await listReferenceFiles(full);
        const origin = origins[entry.name]?.source;
        if (origin) skill.origin = origin;
        skills.push(skill);
      }
    } catch (err) {
      problems.push({ file: entry.isDirectory() ? path.join(full, SKILL_FILE) : full, problem: err instanceof Error ? err.message : String(err) });
    }
  }
  return { skills, problems };
}

/**
 * Reads a reference file of a folder skill. Only files listed in `skill.files` can be read,
 * so a path cannot leave the skill's folder.
 */
export async function readSkillFile(skill: Pick<Skill, 'name' | 'dir' | 'files'>, rel: string): Promise<string> {
  const clean = path.posix.normalize(rel.trim().replace(/\\/g, '/').replace(/^\.\//, ''));
  if (!skill.dir || !skill.files.length) throw new SkillError(`the skill "${skill.name}" has no reference files`);
  if (!skill.files.includes(clean)) {
    throw new SkillError(`"${rel}" is not a file of the skill "${skill.name}"`);
  }
  const abs = path.join(skill.dir, clean);
  const s = await lstat(abs);
  if (!s.isFile() || s.size > MAX_REFERENCE_BYTES) throw new SkillError(`"${clean}" is not a readable text file`);
  return readFile(abs, 'utf8');
}

/** Which `requires` entries the dependencies do not satisfy. */
export function missingRequirements(requires: string[], deps: ReadonlySet<string>): string[] {
  return requires.filter((r) => !r.split('|').some((alt) => deps.has(alt.trim())));
}

/** Dependency and devDependency names from a project's package.json; empty when there is none. */
export async function projectDependencies(root: string | undefined): Promise<Set<string>> {
  if (!root) return new Set();
  try {
    const pkg = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8')) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    return new Set([...Object.keys(pkg.dependencies ?? {}), ...Object.keys(pkg.devDependencies ?? {})]);
  } catch {
    return new Set();
  }
}

export interface SkillSet {
  /** Every skill after overrides, sorted by name, with whether it is active. */
  all: SkillWithStatus[];
  /** Active skills only. */
  active: Skill[];
  problems: SkillProblem[];
}

export interface ResolveSkillsOptions {
  /** Built-in skill folders from installed packs. */
  builtInDirs: string[];
  /** Project root, for project skills and package.json; undefined outside a project. */
  root?: string;
  /** False when the project is not set up with `ske13 init` (no project skills folder). */
  hasProject?: boolean;
}

/** Loads skills from all sources, applies overrides (project > personal > built-in) and activation. */
export async function resolveSkills(opts: ResolveSkillsOptions): Promise<SkillSet> {
  const layers: Array<{ skills: Skill[]; problems: SkillProblem[] }> = [];
  for (const dir of opts.builtInDirs) layers.push(await loadSkillsFromDir(dir, 'built-in'));
  layers.push(await loadSkillsFromDir(paths.globalSkillsDir(), 'personal'));
  if (opts.root && opts.hasProject) layers.push(await loadSkillsFromDir(paths.projectSkillsDir(opts.root), 'project'));

  const byName = new Map<string, { skill: Skill; overrides: SkillSource[] }>();
  for (const layer of layers) {
    for (const skill of layer.skills) {
      const prev = byName.get(skill.name);
      byName.set(skill.name, { skill, overrides: prev ? [...prev.overrides, prev.skill.source] : [] });
    }
  }

  const deps = await projectDependencies(opts.root);
  const all: SkillWithStatus[] = [...byName.values()]
    .map(({ skill, overrides }) => {
      const missing = missingRequirements(skill.requires, deps);
      return missing.length
        ? { ...skill, overrides, active: false, reason: `needs ${missing.join(', ')}` }
        : { ...skill, overrides, active: true };
    })
    .sort((a, b) => a.name.localeCompare(b.name));

  return {
    all,
    active: all.filter((s) => s.active).map(({ active: _a, reason: _r, overrides: _o, ...s }) => s),
    problems: layers.flatMap((l) => l.problems),
  };
}

function skillsDirFor(where: { root?: string; project: boolean }): string {
  if (where.project && !where.root) throw new SkillError('--project needs a project: run inside a repository set up with ske13 init');
  return where.project ? paths.projectSkillsDir(where.root!) : paths.globalSkillsDir();
}

export function skillTemplate(name: string): string {
  return `---
name: ${name}
description: One line saying when this skill helps, e.g. "Our team's conventions for feature folders"
# requires: ["@ngrx/store"]   # optional: only active when the project depends on these
---

# ${name}

Write the guidance the agent should follow when this skill is relevant:
- conventions and patterns to use, with short code examples
- what to avoid, and why
`;
}

/** Creates a skill template in the personal or project folder. Never overwrites. Returns the file path. */
export async function createSkill(name: string, where: { root?: string; project: boolean }): Promise<string> {
  if (!SKILL_NAME.test(name)) throw new SkillError(`"${name}" is not a valid skill name: use lowercase letters, digits and dashes`);
  const dir = skillsDirFor(where);
  await mkdir(dir, { recursive: true });
  const file = path.join(dir, `${name}.md`);
  if (await exists(path.join(dir, name))) throw new SkillError(`a skill folder ${path.join(dir, name)} already exists`);
  try {
    await writeFile(file, skillTemplate(name), { flag: 'wx' });
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'EEXIST') throw new SkillError(`${file} already exists`);
    throw err;
  }
  return file;
}

const exists = (p: string) =>
  stat(p).then(
    () => true,
    () => false,
  );

/**
 * Where to fetch skills from: a GitHub URL (optionally .../tree/<ref>/<path>), any git URL,
 * or a local folder.
 */
export function parseSkillSource(source: string): { kind: 'git'; url: string; ref?: string; subdir?: string } | { kind: 'local'; dir: string } {
  const gh = /^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:\/tree\/([^/]+)(?:\/(.+?))?)?\/?$/.exec(source);
  if (gh) {
    return { kind: 'git', url: `https://github.com/${gh[1]}/${gh[2]}.git`, ...(gh[3] ? { ref: gh[3] } : {}), ...(gh[4] ? { subdir: gh[4] } : {}) };
  }
  if (/^(https?:\/\/|git@|ssh:\/\/|file:\/\/)/.test(source)) return { kind: 'git', url: source };
  return { kind: 'local', dir: path.resolve(source) };
}

export interface AddSkillsResult {
  installed: Array<{ name: string; dir: string; replaced: boolean }>;
  skipped: Array<{ name: string; reason: string }>;
  commit?: string;
}

/** Folders that hold a SKILL.md, up to three levels below `root`. */
async function findSkillFolders(root: string): Promise<string[]> {
  const found: string[] = [];
  const walk = async (dir: string, depth: number): Promise<void> => {
    if (await exists(path.join(dir, SKILL_FILE))) {
      found.push(dir);
      return;
    }
    if (depth >= 3) return;
    for (const e of await readdir(dir, { withFileTypes: true })) {
      if (e.isDirectory() && !e.name.startsWith('.') && e.name !== 'node_modules') await walk(path.join(dir, e.name), depth + 1);
    }
  };
  await walk(root, 0);
  return found.sort();
}

/**
 * Installs folder skills from a git repository or local folder into the personal (or project)
 * skills folder. Re-adding replaces skills installed from the same source; a skill of the same
 * name from elsewhere is kept unless `force`. Never runs anything from the skills.
 */
export async function addSkills(
  source: string,
  where: { root?: string; project: boolean; only?: string[]; force?: boolean },
): Promise<AddSkillsResult> {
  const target = skillsDirFor(where);
  const parsed = parseSkillSource(source);
  let checkout: string;
  let cleanup: string | undefined;
  let commit: string | undefined;

  if (parsed.kind === 'git') {
    cleanup = await mkdtemp(path.join(tmpdir(), 'ske13-skills-'));
    const args = ['clone', '--depth', '1', '--quiet', ...(parsed.ref ? ['--branch', parsed.ref] : []), parsed.url, cleanup];
    try {
      await exec('git', args, { timeout: 120_000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } });
    } catch (err) {
      await rm(cleanup, { recursive: true, force: true });
      const msg = (err as { stderr?: string }).stderr?.trim().split('\n').pop() ?? String(err);
      throw new SkillError(`could not download ${parsed.url}: ${msg}`);
    }
    commit = (await exec('git', ['rev-parse', 'HEAD'], { cwd: cleanup })).stdout.trim();
    checkout = parsed.subdir ? path.join(cleanup, parsed.subdir) : cleanup;
  } else {
    if (!(await exists(parsed.dir))) throw new SkillError(`${parsed.dir} does not exist`);
    checkout = parsed.dir;
  }

  try {
    const folders = await findSkillFolders(checkout);
    if (!folders.length) throw new SkillError(`no skills (folders with ${SKILL_FILE}) found in ${source}`);
    const sources = await readSources(target);
    const result: AddSkillsResult = { installed: [], skipped: [], ...(commit ? { commit } : {}) };
    const wanted = where.only?.length ? new Set(where.only) : undefined;

    await mkdir(target, { recursive: true });
    for (const folder of folders) {
      const name = path.basename(folder);
      if (wanted && !wanted.has(name)) continue;
      try {
        parseSkill(await readFile(path.join(folder, SKILL_FILE), 'utf8'), path.join(folder, SKILL_FILE), 'personal', name);
      } catch (err) {
        result.skipped.push({ name, reason: err instanceof Error ? err.message : String(err) });
        continue;
      }
      const dest = path.join(target, name);
      const occupied = (await exists(dest)) || (await exists(`${dest}.md`));
      const ours = sources[name]?.source === source;
      if (occupied && !ours && !where.force) {
        result.skipped.push({ name, reason: `a skill "${name}" already exists in ${target} (use --force to replace it)` });
        continue;
      }
      await rm(dest, { recursive: true, force: true });
      await rm(`${dest}.md`, { force: true });
      // Copy regular files and folders only; links are skipped so nothing outside the skill comes along.
      await cp(folder, dest, {
        recursive: true,
        filter: async (src) => {
          const s = await lstat(src);
          return !s.isSymbolicLink() && path.basename(src) !== '.git';
        },
      });
      sources[name] = { source, ...(commit ? { commit } : {}), installedAt: new Date().toISOString() };
      result.installed.push({ name, dir: dest, replaced: occupied });
    }
    if (wanted) {
      for (const name of wanted) {
        if (!folders.some((f) => path.basename(f) === name)) result.skipped.push({ name, reason: 'not found in the source' });
      }
    }
    await writeFile(path.join(target, SOURCES_FILE), JSON.stringify(sources, null, 2) + '\n');
    return result;
  } finally {
    if (cleanup) await rm(cleanup, { recursive: true, force: true });
  }
}

/** Removes a personal (or project) skill: its folder or file. Returns what was removed. */
export async function removeSkill(name: string, where: { root?: string; project: boolean }): Promise<string> {
  if (!SKILL_NAME.test(name)) throw new SkillError(`"${name}" is not a valid skill name`);
  const dir = skillsDirFor(where);
  const folder = path.join(dir, name);
  const file = `${folder}.md`;
  let removed: string | undefined;
  if (await exists(folder)) {
    await rm(folder, { recursive: true, force: true });
    removed = folder;
  } else if (await exists(file)) {
    await rm(file);
    removed = file;
  }
  if (!removed) throw new SkillError(`no ${where.project ? 'project' : 'personal'} skill named "${name}" in ${dir}`);
  const sources = await readSources(dir);
  if (sources[name]) {
    delete sources[name];
    await writeFile(path.join(dir, SOURCES_FILE), JSON.stringify(sources, null, 2) + '\n');
  }
  return removed;
}
