import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createRepoTools, isSecretFile, normalizeRepoPath } from './repo-tools.js';

const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, stdio: 'pipe' }).toString();

async function makeRepo(): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), 'ske13-tools-'));
  git(dir, 'init', '-q', '-b', 'main');
  await mkdir(path.join(dir, 'src/app/auth'), { recursive: true });
  await mkdir(path.join(dir, 'dist'), { recursive: true });
  await writeFile(path.join(dir, '.gitignore'), 'dist/\n');
  await writeFile(
    path.join(dir, 'src/app/auth/auth.interceptor.ts'),
    "export const authInterceptor: HttpInterceptorFn = (req, next) => next(req);\n",
  );
  await writeFile(path.join(dir, 'src/app/auth/auth.guard.ts'), 'export const authGuard: CanActivateFn = () => true;\n');
  await writeFile(path.join(dir, 'src/app/app.config.ts'), Array.from({ length: 10 }, (_, i) => `line ${i + 1}`).join('\n') + '\n');
  await writeFile(path.join(dir, '.env'), 'API_TOKEN=HttpInterceptorFn-secret\n');
  await writeFile(path.join(dir, 'dist/main.js'), 'HttpInterceptorFn built\n');
  return dir;
}

describe('repo tools', () => {
  it('lists folders with counts and files, without ignored or secret files', async () => {
    const tools = createRepoTools(await makeRepo(), { maxChars: 100_000 });
    const root = await tools.listFiles('');
    expect(root).toContain('src/  (3 files)');
    expect(root).toContain('.gitignore');
    expect(root).not.toContain('.env');
    expect(root).not.toContain('dist');
    expect(await tools.listFiles('src/app')).toContain('src/app/auth/  (2 files)');
  });

  it('searches contents, skipping ignored and secret files', async () => {
    const tools = createRepoTools(await makeRepo(), { maxChars: 100_000 });
    const out = await tools.search('HttpInterceptorFn|CanActivateFn');
    expect(out).toContain('src/app/auth/auth.interceptor.ts:1:');
    expect(out).toContain('src/app/auth/auth.guard.ts:1:');
    expect(out).not.toContain('.env');
    expect(out).not.toContain('dist/');
    expect(await tools.search('nothing-matches-this')).toMatch(/^No matches/);
  });

  it('reads numbered line ranges and refuses secrets, ignored files and paths outside the repo', async () => {
    const tools = createRepoTools(await makeRepo(), { maxChars: 100_000 });
    const part = await tools.readFile('src/app/app.config.ts', { offset: 3, limit: 2 });
    expect(part).toContain('(lines 3-4 of 10)');
    expect(part).toContain('   4| line 4');
    expect(part).toContain('read_file with offset=5');
    expect(await tools.readFile('.env')).toMatch(/^Error: .*secrets/);
    expect(await tools.readFile('dist/main.js')).toMatch(/^Error: .*not a file in the repository/);
    expect(await tools.readFile('../etc/passwd')).toMatch(/^Error: .*outside the repository/);
  });

  it('stops returning content once the read budget is spent', async () => {
    const tools = createRepoTools(await makeRepo(), { maxChars: 60 });
    expect(await tools.readFile('src/app/app.config.ts')).toContain('cut: read budget reached');
    expect(await tools.listFiles('')).toMatch(/read budget for this question is used up/);
    expect(tools.charsUsed).toBeLessThanOrEqual(60 + 40);
  });
});

describe('path rules', () => {
  it('normalizes paths and recognizes secret files', () => {
    expect(normalizeRepoPath('./src/app/')).toBe('src/app');
    expect(normalizeRepoPath('/src')).toBe('src');
    expect(normalizeRepoPath('')).toBe('');
    expect(isSecretFile('config/.env.production')).toBe(true);
    expect(isSecretFile('certs/server.key')).toBe(true);
    expect(isSecretFile('src/app/key.service.ts')).toBe(false);
  });
});
