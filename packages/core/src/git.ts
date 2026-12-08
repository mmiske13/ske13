import { execFile } from 'node:child_process';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import type { ChangedFile, DiffBundle } from './types.js';

const exec = promisify(execFile);
const MAX_FILE_BYTES = 100_000;

/** Paths that are noise for a code review. */
const EXCLUDES = [
  'package-lock.json',
  'pnpm-lock.yaml',
  'yarn.lock',
  'bun.lockb',
  '**/dist/**',
  '**/*.min.js',
  '**/*.map',
  '**/*.snap',
];
const PATHSPEC = ['--', '.', ...EXCLUDES.map((p) => `:(exclude,glob)${p}`)];

export class GitError extends Error {
  override name = 'GitError';
}

async function git(cwd: string, args: string[]): Promise<string> {
  try {
    const { stdout } = await exec('git', args, { cwd, maxBuffer: 64 * 1024 * 1024 });
    return stdout;
  } catch (err) {
    const e = err as { stderr?: string; message: string };
    throw new GitError(`git ${args.join(' ')} failed: ${(e.stderr || e.message).trim()}`);
  }
}

export async function gitToplevel(cwd: string): Promise<string | undefined> {
  try {
    return (await git(cwd, ['rev-parse', '--show-toplevel'])).trim();
  } catch {
    return undefined;
  }
}

async function refExists(cwd: string, ref: string): Promise<boolean> {
  try {
    await git(cwd, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]);
    return true;
  } catch {
    return false;
  }
}

/** --base, else config, else origin/HEAD → origin/main → origin/master, else HEAD (uncommitted only). */
export async function resolveBaseRef(cwd: string, ...preferred: (string | undefined)[]): Promise<string> {
  for (const ref of preferred) {
    if (!ref) continue;
    if (await refExists(cwd, ref)) return ref;
    throw new GitError(`base ref "${ref}" does not exist`);
  }
  for (const ref of ['origin/HEAD', 'origin/main', 'origin/master']) {
    if (await refExists(cwd, ref)) return ref;
  }
  return 'HEAD';
}

function parseNameStatus(out: string): ChangedFile[] {
  const files: ChangedFile[] = [];
  for (const line of out.split('\n')) {
    if (!line.trim()) continue;
    const [code = '', ...rest] = line.split('\t');
    const filePath = rest[rest.length - 1];
    if (!filePath) continue;
    const status: ChangedFile['status'] =
      code.startsWith('A') ? 'added' : code.startsWith('D') ? 'deleted' : code.startsWith('R') ? 'renamed' : 'modified';
    files.push({ path: filePath, status });
  }
  return files;
}

export async function readTextFile(abs: string): Promise<string | undefined> {
  try {
    const s = await stat(abs);
    if (!s.isFile() || s.size > MAX_FILE_BYTES) return undefined;
    const buf = await readFile(abs);
    if (buf.includes(0)) return undefined; // binary
    return buf.toString('utf8');
  } catch {
    return undefined;
  }
}

function syntheticDiff(filePath: string, content: string): string {
  const lines = content.split('\n');
  return [
    `diff --git a/${filePath} b/${filePath}`,
    'new file (untracked)',
    '--- /dev/null',
    `+++ b/${filePath}`,
    `@@ -0,0 +1,${lines.length} @@`,
    ...lines.map((l) => `+${l}`),
  ].join('\n');
}

export interface CollectDiffOptions {
  base?: string;
  configuredBase?: string;
  staged?: boolean;
  maxChars: number;
}

/**
 * Collects the changes to review, read-only:
 * - staged: index vs HEAD
 * - otherwise: working tree (incl. untracked files) vs merge-base(base, HEAD)
 */
export async function collectDiff(root: string, opts: CollectDiffOptions): Promise<DiffBundle> {
  let base: string;
  let diffArgs: string[];
  if (opts.staged) {
    base = 'staged';
    diffArgs = ['--cached'];
  } else {
    const ref = await resolveBaseRef(root, opts.base, opts.configuredBase);
    const target = ref === 'HEAD' ? 'HEAD' : (await git(root, ['merge-base', ref, 'HEAD'])).trim();
    base = ref;
    diffArgs = [target];
  }

  let diff = await git(root, ['diff', '--no-color', '-M', ...diffArgs, ...PATHSPEC]);
  const files = parseNameStatus(await git(root, ['diff', '--name-status', '-M', ...diffArgs, ...PATHSPEC]));

  if (!opts.staged) {
    const untracked = (await git(root, ['ls-files', '--others', '--exclude-standard', ...PATHSPEC]))
      .split('\n')
      .filter(Boolean);
    for (const p of untracked) {
      const content = await readTextFile(path.join(root, p));
      files.push({ path: p, status: 'untracked', ...(content === undefined ? {} : { content }) });
      if (content !== undefined) diff += (diff.endsWith('\n') || !diff ? '' : '\n') + syntheticDiff(p, content) + '\n';
    }
  }

  for (const f of files) {
    if (f.status !== 'deleted' && f.content === undefined) {
      const content = await readTextFile(path.join(root, f.path));
      if (content !== undefined) f.content = content;
    }
  }

  return fitBudget({ base, diff, files, truncated: false }, opts.maxChars);
}

/** Drops full file contents (largest first), then truncates the diff, to stay within maxChars. */
export function fitBudget(bundle: DiffBundle, maxChars: number): DiffBundle {
  const size = () => bundle.diff.length + bundle.files.reduce((n, f) => n + (f.content?.length ?? 0), 0);
  if (size() <= maxChars) return bundle;
  bundle.truncated = true;
  const bySize = [...bundle.files].filter((f) => f.content).sort((a, b) => b.content!.length - a.content!.length);
  for (const f of bySize) {
    if (size() <= maxChars) break;
    delete f.content;
  }
  if (bundle.diff.length > maxChars) {
    bundle.diff = bundle.diff.slice(0, maxChars) + '\n… [diff truncated by ske13: over budget]\n';
  }
  return bundle;
}
