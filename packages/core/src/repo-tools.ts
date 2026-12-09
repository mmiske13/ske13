import { execFile } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';
import { readTextFile } from './git.js';

const exec = promisify(execFile);

/**
 * Files never shown to the model, even when git tracks them: they commonly hold secrets.
 * Matched against the file name.
 */
const SECRET_FILE = [
  /^\.env(\..*)?$/,
  /^\.npmrc$/,
  /^\.netrc$/,
  /^id_(rsa|dsa|ecdsa|ed25519)(\.pub)?$/,
  /\.(pem|key|p12|pfx|jks|keystore)$/,
  /^credentials.*\.json$/,
  /^secrets?\..*$/,
];

export function isSecretFile(rel: string): boolean {
  const name = path.posix.basename(rel);
  return SECRET_FILE.some((re) => re.test(name));
}

const MAX_LIST_ENTRIES = 300;
const MAX_SEARCH_MATCHES = 100;
const MAX_MATCH_LINE = 200;
const DEFAULT_READ_LINES = 400;
const MAX_READ_LINES = 1000;

export interface RepoToolsOptions {
  /** Total characters all tool results may return in one run; later calls are told to stop. */
  maxChars: number;
}

/** Read-only access to a repository for an agent: git-listed files only, secrets excluded. */
export interface RepoTools {
  /** Folders (with file counts) and files directly under `dir` (repo-relative, "" or "." for the root). */
  listFiles(dir?: string): Promise<string>;
  /** Regex search over file contents, like `git grep -n -E`. */
  search(pattern: string, opts?: { path?: string; ignoreCase?: boolean }): Promise<string>;
  /** Numbered lines of a text file, `limit` lines from line `offset` (1-based). */
  readFile(file: string, opts?: { offset?: number; limit?: number }): Promise<string>;
  /** Characters returned so far. */
  readonly charsUsed: number;
}

class RepoToolError extends Error {}

/** Normalizes a model-given path to repo-relative POSIX form; rejects paths that leave the repo. */
export function normalizeRepoPath(p: string | undefined): string {
  const raw = (p ?? '').trim().replace(/\\/g, '/');
  const rel = path.posix.normalize(raw.replace(/^\/+/, '') || '.');
  if (rel === '..' || rel.startsWith('../')) throw new RepoToolError(`"${p}" is outside the repository`);
  return rel === '.' ? '' : rel.replace(/\/+$/, '');
}

export function createRepoTools(root: string, opts: RepoToolsOptions): RepoTools {
  let listing: Promise<string[]> | undefined;
  let charsUsed = 0;

  const files = () =>
    (listing ??= exec('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
      cwd: root,
      maxBuffer: 64 * 1024 * 1024,
    }).then(({ stdout }) => [...new Set(stdout.split('\0').filter((f) => f && !isSecretFile(f)))].sort()));

  /** Charges a result against the budget, or replaces it with a stop notice once the budget is spent. */
  const charge = (text: string): string => {
    if (charsUsed >= opts.maxChars) {
      return 'The read budget for this question is used up. Answer now with what you have found, and say what you could not check.';
    }
    const room = opts.maxChars - charsUsed;
    const out = text.length > room ? `${text.slice(0, room)}\n… (cut: read budget reached)` : text;
    charsUsed += out.length;
    return out;
  };

  const guarded = async (fn: () => Promise<string>): Promise<string> => {
    try {
      return charge(await fn());
    } catch (err) {
      if (err instanceof RepoToolError) return `Error: ${err.message}`;
      throw err;
    }
  };

  return {
    get charsUsed() {
      return charsUsed;
    },

    listFiles: (dir) =>
      guarded(async () => {
        const base = normalizeRepoPath(dir);
        const prefix = base ? `${base}/` : '';
        const dirs = new Map<string, number>();
        const direct: string[] = [];
        for (const f of await files()) {
          if (!f.startsWith(prefix)) continue;
          const rest = f.slice(prefix.length);
          const slash = rest.indexOf('/');
          if (slash === -1) direct.push(rest);
          else dirs.set(rest.slice(0, slash), (dirs.get(rest.slice(0, slash)) ?? 0) + 1);
        }
        if (!dirs.size && !direct.length) {
          if ((await files()).includes(base)) throw new RepoToolError(`"${base}" is a file; use read_file`);
          throw new RepoToolError(`no files under "${base || '.'}"`);
        }
        const entries = [
          ...[...dirs].map(([name, n]) => `${prefix}${name}/  (${n} file${n === 1 ? '' : 's'})`),
          ...direct.map((name) => `${prefix}${name}`),
        ];
        const shown = entries.slice(0, MAX_LIST_ENTRIES);
        if (entries.length > shown.length) shown.push(`… and ${entries.length - shown.length} more; list a subfolder`);
        return shown.join('\n');
      }),

    search: (pattern, o = {}) =>
      guarded(async () => {
        if (!pattern.trim()) throw new RepoToolError('empty search pattern');
        const scope = normalizeRepoPath(o.path);
        const args = ['grep', '-n', '-I', '-E', '--untracked', '--exclude-standard', '--no-color'];
        if (o.ignoreCase) args.push('-i');
        args.push('-e', pattern, '--', scope || '.');
        let stdout: string;
        try {
          ({ stdout } = await exec('git', args, { cwd: root, maxBuffer: 16 * 1024 * 1024, timeout: 20_000 }));
        } catch (err) {
          const e = err as { code?: number; stderr?: string };
          if (e.code === 1) return `No matches for /${pattern}/${scope ? ` in ${scope}` : ''}.`;
          throw new RepoToolError(`search failed: ${(e.stderr ?? String(err)).trim().split('\n')[0]}`);
        }
        const lines = stdout.split('\n').filter((l) => {
          if (!l) return false;
          const file = l.slice(0, l.indexOf(':'));
          return !isSecretFile(file);
        });
        if (!lines.length) return `No matches for /${pattern}/${scope ? ` in ${scope}` : ''}.`;
        const shown = lines
          .slice(0, MAX_SEARCH_MATCHES)
          .map((l) => (l.length > MAX_MATCH_LINE ? `${l.slice(0, MAX_MATCH_LINE)}…` : l));
        if (lines.length > shown.length) {
          shown.push(`… ${lines.length - shown.length} more matches; narrow the pattern or the path`);
        }
        return shown.join('\n');
      }),

    readFile: (file, o = {}) =>
      guarded(async () => {
        const rel = normalizeRepoPath(file);
        if (!rel) throw new RepoToolError('give a file path');
        if (isSecretFile(rel)) throw new RepoToolError(`"${rel}" may contain secrets and is not readable`);
        if (!(await files()).includes(rel)) {
          throw new RepoToolError(`"${rel}" is not a file in the repository (or is ignored by git); use list_files`);
        }
        const content = await readTextFile(path.join(root, rel));
        if (content === undefined) throw new RepoToolError(`"${rel}" is binary or over 100 KB`);
        const all = content.split('\n');
        if (all.length > 1 && all[all.length - 1] === '') all.pop();
        const offset = Math.max(1, Math.floor(o.offset ?? 1));
        const limit = Math.min(MAX_READ_LINES, Math.max(1, Math.floor(o.limit ?? DEFAULT_READ_LINES)));
        if (offset > all.length) throw new RepoToolError(`"${rel}" has only ${all.length} lines`);
        const end = Math.min(all.length, offset + limit - 1);
        const body = all
          .slice(offset - 1, end)
          .map((line, i) => `${String(offset + i).padStart(4)}| ${line}`)
          .join('\n');
        const more = end < all.length ? `\n… ${all.length - end} more lines; read_file with offset=${end + 1}` : '';
        return `${rel} (lines ${offset}-${end} of ${all.length})\n${body}${more}`;
      }),
  };
}
