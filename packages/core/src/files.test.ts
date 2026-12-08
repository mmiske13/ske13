import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_REVIEW } from './config.js';
import { collectFiles } from './files.js';
import { runAudit } from './pipeline.js';
import type { ProjectConfig, ReviewInput, ReviewProvider } from './types.js';

const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, stdio: 'pipe' }).toString();

async function makeApp(): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), 'ske13-audit-'));
  git(dir, 'init', '-q', '-b', 'main');
  const feature = path.join(dir, 'src/app/transactions');
  await mkdir(feature, { recursive: true });
  await mkdir(path.join(dir, 'src/app/other'), { recursive: true });
  await mkdir(path.join(dir, 'dist'), { recursive: true });
  await writeFile(path.join(dir, '.gitignore'), 'dist/\n');
  await writeFile(path.join(feature, 'list.component.ts'), 'export class ListComponent {}\n');
  await writeFile(path.join(feature, 'list.component.html'), '<ul></ul>\n');
  await writeFile(path.join(feature, 'list.component.spec.ts'), "describe('x', () => {});\n");
  await writeFile(path.join(feature, 'logo.png'), Buffer.from([0x89, 0x50, 0x00, 0x01]));
  await writeFile(path.join(feature, 'big.service.ts'), 'x'.repeat(500));
  await writeFile(path.join(dir, 'src/app/other/other.ts'), 'export const other = 1;\n');
  await writeFile(path.join(dir, 'dist/main.js'), 'built\n');
  return dir;
}

describe('collectFiles', () => {
  it('selects source files in the folder only, skips tests, binaries and ignored files', async () => {
    const root = await makeApp();
    const sel = await collectFiles(root, ['src/app/transactions'], { cwd: root, maxChars: 10_000 });
    expect(sel.scope).toEqual(['src/app/transactions']);
    expect(sel.files.map((f) => f.path)).toEqual([
      'src/app/transactions/big.service.ts',
      'src/app/transactions/list.component.html',
      'src/app/transactions/list.component.ts',
    ]);
    expect(sel.excludedTests).toBe(1);
    expect(sel.files.every((f) => f.status === 'existing' && f.content)).toBe(true);
  });

  it('includes tests on request and resolves paths from a subfolder', async () => {
    const root = await makeApp();
    const sel = await collectFiles(root, ['transactions'], { cwd: path.join(root, 'src/app'), maxChars: 10_000, withTests: true });
    expect(sel.scope).toEqual(['src/app/transactions']);
    expect(sel.files.map((f) => f.path)).toContain('src/app/transactions/list.component.spec.ts');
  });

  it('skips whole files that do not fit the budget', async () => {
    const root = await makeApp();
    const sel = await collectFiles(root, ['src/app/transactions'], { cwd: root, maxChars: 100 });
    expect(sel.skipped).toContainEqual({ path: 'src/app/transactions/big.service.ts', reason: 'over budget' });
    expect(sel.totalChars).toBeLessThanOrEqual(100);
  });

  it('rejects paths outside the repo or missing', async () => {
    const root = await makeApp();
    await expect(collectFiles(root, ['../'], { cwd: root, maxChars: 100 })).rejects.toThrow(/outside the repository/);
    await expect(collectFiles(root, ['nope'], { cwd: root, maxChars: 100 })).rejects.toThrow(/does not exist/);
  });
});

describe('runAudit', () => {
  it('sends files in audit mode and fails on a blocking finding', async () => {
    process.env.SKE13_HOME = await mkdtemp(path.join(tmpdir(), 'ske13-home-'));
    const root = await makeApp();
    const config: ProjectConfig = {
      version: 1, name: 'app', root, mode: 'personal', rulePack: 'angular', gates: [],
      review: { ...DEFAULT_REVIEW }, context: {},
    };
    let seen: ReviewInput | undefined;
    const provider: ReviewProvider = {
      id: 'fake',
      review: async (input) => {
        seen = input;
        return {
          summary: 's', model: 'm', usage: { inputTokens: 1, outputTokens: 1 },
          findings: [{ severity: 'major', rule: 'angular/onpush', file: 'src/app/transactions/list.component.ts', message: 'no OnPush' }],
        };
      },
    };
    const selection = await collectFiles(root, ['src/app/transactions'], { cwd: root, maxChars: 10_000 });
    const report = await runAudit(config, { selection, rules: 'R', provider });
    expect(seen?.mode).toBe('audit');
    expect(seen?.diff).toBe('');
    expect(report).toMatchObject({ kind: 'audit', passed: false, scope: ['src/app/transactions'], gates: [] });
  });
});
