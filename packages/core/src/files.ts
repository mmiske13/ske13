import { execFile } from 'node:child_process';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { GitError, readTextFile } from './git.js';
import type { ChangedFile, SkippedFile } from './types.js';

const exec = promisify(execFile);

export const AUDIT_EXTENSIONS = ['.ts', '.html', '.scss', '.css', '.sass', '.less', '.json'];
const TEST_FILE = /\.(spec|test|cy|e2e)\.ts$/;

export interface CollectFilesOptions {
  /** Directory the user's paths are relative to (usually process.cwd()). */
  cwd: string;
  maxChars: number;
  withTests?: boolean;
}

export interface FileSelection {
  /** Repo-relative paths the user asked for. */
  scope: string[];
  files: ChangedFile[];
  skipped: SkippedFile[];
  /** Test files left out because --with-tests was not given. */
  excludedTests: number;
  totalChars: number;
}

/** Rough token estimate for budgeting messages (about 4 characters per token for code). */
export function estimateTokens(chars: number): number {
  return Math.ceil(chars / 4);
}

/** Validates user paths and returns them relative to the repo root. Throws on paths outside the repo. */
export async function resolveScope(root: string, cwd: string, paths: string[]): Promise<string[]> {
  if (!paths.length) throw new GitError('give at least one folder or file to review');
  const scope: string[] = [];
  for (const p of paths) {
    const abs = path.resolve(cwd, p);
    const rel = path.relative(root, abs);
    if (rel.startsWith('..') || path.isAbsolute(rel)) throw new GitError(`"${p}" is outside the repository`);
    try {
      await stat(abs);
    } catch {
      throw new GitError(`"${p}" does not exist`);
    }
    scope.push(rel === '' ? '.' : rel.split(path.sep).join('/'));
  }
  return [...new Set(scope)];
}

/**
 * Selects the current content of files under `paths` for an audit, read-only:
 * git-listed files only (tracked, or untracked and not ignored), source extensions,
 * no tests unless asked, whole files only, within the character budget.
 */
export async function collectFiles(root: string, paths: string[], opts: CollectFilesOptions): Promise<FileSelection> {
  const scope = await resolveScope(root, opts.cwd, paths);
  const { stdout } = await exec('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', ...scope], {
    cwd: root,
    maxBuffer: 64 * 1024 * 1024,
  });
  const listed = [...new Set(stdout.split('\0').filter(Boolean))].sort();

  const files: ChangedFile[] = [];
  const skipped: SkippedFile[] = [];
  let excludedTests = 0;
  let totalChars = 0;

  for (const rel of listed) {
    if (!AUDIT_EXTENSIONS.includes(path.extname(rel))) continue;
    if (rel.endsWith('package-lock.json')) continue;
    if (!opts.withTests && TEST_FILE.test(rel)) {
      excludedTests++;
      continue;
    }
    const content = await readTextFile(path.join(root, rel));
    if (content === undefined) {
      skipped.push({ path: rel, reason: 'binary, missing or over 100 KB' });
      continue;
    }
    if (totalChars + content.length > opts.maxChars) {
      skipped.push({ path: rel, reason: 'over budget' });
      continue;
    }
    totalChars += content.length;
    files.push({ path: rel, status: 'existing', content });
  }

  return { scope, files, skipped, excludedTests, totalChars };
}
