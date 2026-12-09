import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { detectAngularProject } from './detect.js';
import { angularRules } from './rules.js';

describe('detectAngularProject', () => {
  it('detects an Angular CLI workspace with karma, lint and pnpm', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'ske13-ng-'));
    await writeFile(
      path.join(dir, 'package.json'),
      JSON.stringify({ scripts: { lint: 'ng lint' }, dependencies: { '@angular/core': '^19.2.0', rxjs: '~7.8.0' } }),
    );
    await writeFile(
      path.join(dir, 'angular.json'),
      JSON.stringify({
        projects: {
          wallet: {
            projectType: 'application',
            architect: {
              build: { builder: '@angular-devkit/build-angular:application' },
              test: { builder: '@angular-devkit/build-angular:karma' },
              lint: { builder: '@angular-eslint/builder:lint' },
            },
          },
        },
      }),
    );
    await writeFile(path.join(dir, 'pnpm-lock.yaml'), '');

    const p = await detectAngularProject(dir);
    expect(p).toMatchObject({ isAngular: true, major: 19, packageManager: 'pnpm', testRunner: 'karma', defaultProject: 'wallet' });
    expect(p.gates.map((g) => g.command)).toEqual([
      'pnpm run lint',
      'pnpm exec ng test --watch=false --browsers=ChromeHeadless',
      'pnpm exec ng build wallet',
    ]);
  });

  it('detects Playwright from the dependency or a config file', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'ske13-pw-'));
    await writeFile(
      path.join(dir, 'package.json'),
      JSON.stringify({ dependencies: { '@angular/core': '^20.3.0' }, devDependencies: { '@playwright/test': '^1.56.0' } }),
    );
    const p = await detectAngularProject(dir);
    expect(p.e2eRunner).toBe('playwright');
    expect(p.context['e2e runner']).toBe('Playwright ^1.56.0');

    const bare = await mkdtemp(path.join(tmpdir(), 'ske13-pwcfg-'));
    await writeFile(path.join(bare, 'playwright.config.ts'), 'export default {};\n');
    expect((await detectAngularProject(bare)).e2eRunner).toBe('playwright');
  });

  it('returns no gates for a non-Angular folder', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'ske13-empty-'));
    const p = await detectAngularProject(dir);
    expect(p.isAngular).toBe(false);
    expect(p.gates).toEqual([]);
  });
});

describe('angularRules', () => {
  it('mentions the version and control flow', () => {
    const r = angularRules(18);
    expect(r).toContain('Angular 18');
    expect(r).toContain('[angular/control-flow]');
  });
});
