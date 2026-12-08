import { execFileSync } from 'node:child_process';
import { mkdtemp, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { collectDiff, fitBudget } from './git.js';
import { runGate } from './gates.js';
import { projectId, paths } from './paths.js';
import { loadProjectConfig, saveProjectConfig, DEFAULT_REVIEW } from './config.js';
import { runCheck } from './pipeline.js';
import type { ProjectConfig, ReviewProvider } from './types.js';

const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, stdio: 'pipe' }).toString();

async function makeRepo(): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), 'ske13-repo-'));
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'config', 'user.email', 'test@example.com');
  git(dir, 'config', 'user.name', 'ske13 test');
  await writeFile(path.join(dir, 'a.ts'), 'export const a = 1;\n');
  await writeFile(path.join(dir, 'package-lock.json'), '{}\n');
  git(dir, 'add', '.');
  git(dir, 'commit', '-q', '-m', 'init');
  return dir;
}

beforeEach(async () => {
  process.env.SKE13_HOME = await mkdtemp(path.join(tmpdir(), 'ske13-home-'));
});

describe('paths', () => {
  it('gives distinct ids to same-named folders', () => {
    expect(projectId('/x/app')).not.toBe(projectId('/y/app'));
    expect(projectId('/x/app')).toMatch(/^app-[0-9a-f]{8}$/);
  });
});

describe('runGate', () => {
  it('passes on exit 0 and fails with output on non-zero', async () => {
    const ok = await runGate({ name: 'ok', command: 'echo hello' }, tmpdir());
    expect(ok.passed).toBe(true);
    expect(ok.output).toContain('hello');
    const bad = await runGate({ name: 'bad', command: 'echo boom >&2; exit 3' }, tmpdir());
    expect(bad).toMatchObject({ passed: false, exitCode: 3, failureReason: 'exit-code' });
    expect(bad.output).toContain('boom');
  });

  it('kills a gate that times out', async () => {
    const r = await runGate({ name: 'slow', command: 'sleep 5', timeoutMs: 200 }, tmpdir());
    expect(r).toMatchObject({ passed: false, failureReason: 'timeout' });
    expect(r.durationMs).toBeLessThan(3000);
  });
});

describe('collectDiff', () => {
  it('includes modified and untracked files, excludes lockfiles, and is read-only', async () => {
    const repo = await makeRepo();
    await writeFile(path.join(repo, 'a.ts'), 'export const a = 2;\n');
    await writeFile(path.join(repo, 'package-lock.json'), '{"changed":true}\n');
    await mkdir(path.join(repo, 'src'));
    await writeFile(path.join(repo, 'src/b.ts'), 'export const b = 1;\n');
    const before = git(repo, 'status', '--porcelain');

    const bundle = await collectDiff(repo, { maxChars: 100_000 });
    expect(bundle.base).toBe('HEAD');
    expect(bundle.files.map((f) => [f.path, f.status])).toEqual([
      ['a.ts', 'modified'],
      ['src/b.ts', 'untracked'],
    ]);
    expect(bundle.diff).toContain('+export const a = 2;');
    expect(bundle.diff).toContain('+export const b = 1;');
    expect(bundle.diff).not.toContain('package-lock');
    expect(git(repo, 'status', '--porcelain')).toBe(before);
  });

  it('rejects an unknown base ref', async () => {
    const repo = await makeRepo();
    await expect(collectDiff(repo, { base: 'nope', maxChars: 1000 })).rejects.toThrow(/does not exist/);
  });
});

describe('fitBudget', () => {
  it('drops file contents before truncating the diff', () => {
    const b = fitBudget(
      { base: 'HEAD', diff: 'd'.repeat(50), files: [{ path: 'x', status: 'modified', content: 'c'.repeat(100) }], truncated: false },
      80,
    );
    expect(b.truncated).toBe(true);
    expect(b.files[0]!.content).toBeUndefined();
    expect(b.diff).toBe('d'.repeat(50));
  });
});

describe('config + pipeline', () => {
  const config = (root: string, gates: ProjectConfig['gates']): ProjectConfig => ({
    version: 1,
    name: 'demo',
    root,
    mode: 'personal',
    rulePack: 'angular',
    gates,
    review: { ...DEFAULT_REVIEW },
    context: { framework: 'Angular ^19.0.0' },
  });

  it('stores config under SKE13_HOME, not in the repo', async () => {
    const repo = await makeRepo();
    const file = await saveProjectConfig(config(repo, []));
    expect(file.startsWith(process.env.SKE13_HOME!)).toBe(true);
    expect(file).toBe(paths.projectConfig(repo));
    expect((await loadProjectConfig(repo))?.name).toBe('demo');
    expect(git(repo, 'status', '--porcelain')).toBe('');
  });

  it('fails on a failed required gate and on a blocking finding', async () => {
    const repo = await makeRepo();
    await writeFile(path.join(repo, 'a.ts'), 'export const a: any = 2;\n');
    const provider: ReviewProvider = {
      id: 'fake',
      review: async (input) => {
        expect(input.diff).toContain('any');
        expect(input.rules).toBe('RULES');
        return {
          summary: 'one issue',
          model: 'fake-model',
          usage: { inputTokens: 1, outputTokens: 1 },
          findings: [{ severity: 'major', rule: 'ts/no-any', file: 'a.ts', line: 1, message: 'no any' }],
        };
      },
    };
    const report = await runCheck(config(repo, [{ name: 'lint', command: 'exit 1' }, { name: 'opt', command: 'exit 1', required: false }]), {
      rules: 'RULES',
      provider,
    });
    expect(report.passed).toBe(false);
    expect(report.failReasons).toHaveLength(2);
    expect(report.review.status).toBe('done');
  });

  it('does not call the model in a dry run, but still runs gates', async () => {
    const repo = await makeRepo();
    await writeFile(path.join(repo, 'a.ts'), 'export const a = 2;\n');
    let called = false;
    const provider: ReviewProvider = {
      id: 'fake',
      review: async () => {
        called = true;
        throw new Error('must not be called');
      },
    };
    const report = await runCheck(config(repo, [{ name: 'lint', command: 'exit 1' }]), { rules: '', provider, dryRun: true });
    expect(called).toBe(false);
    expect(report.review).toEqual({ status: 'skipped', reason: 'dry run' });
    expect(report.preview?.files).toEqual(['a.ts']);
    expect(report.passed).toBe(false);
  });

  it('skips the review when nothing changed', async () => {
    const repo = await makeRepo();
    const report = await runCheck(config(repo, [{ name: 'ok', command: 'true' }]), { rules: '', provider: undefined });
    expect(report.passed).toBe(true);
    expect(report.review).toEqual({ status: 'skipped', reason: 'no changes against HEAD' });
  });
});
