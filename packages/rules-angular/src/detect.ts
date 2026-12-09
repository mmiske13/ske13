import { access, readFile } from 'node:fs/promises';
import path from 'node:path';
import type { GateConfig } from '@ske13/core';

export interface AngularProject {
  isAngular: boolean;
  angularVersion?: string;
  /** Major version as a number, when it can be read. */
  major?: number;
  packageManager: 'npm' | 'pnpm' | 'yarn' | 'bun';
  testRunner: 'karma' | 'jest' | 'vitest' | 'web-test-runner' | 'unknown' | 'none';
  /** End-to-end test runner, when one is installed. */
  e2eRunner: 'playwright' | 'cypress' | 'none';
  hasLint: boolean;
  hasSsr: boolean;
  defaultProject?: string;
  gates: GateConfig[];
  context: Record<string, string>;
}

interface PackageJson {
  scripts?: Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
}

interface AngularJson {
  defaultProject?: string;
  projects?: Record<string, { projectType?: string; architect?: Record<string, { builder?: string }> }>;
}

const exists = (p: string) =>
  access(p).then(
    () => true,
    () => false,
  );

async function readJsonFile<T>(p: string): Promise<T | undefined> {
  try {
    return JSON.parse(await readFile(p, 'utf8')) as T;
  } catch {
    return undefined;
  }
}

export function parseMajor(version: string | undefined): number | undefined {
  const m = version?.match(/(\d+)/);
  return m ? Number(m[1]) : undefined;
}

async function detectPackageManager(root: string): Promise<AngularProject['packageManager']> {
  if (await exists(path.join(root, 'pnpm-lock.yaml'))) return 'pnpm';
  if (await exists(path.join(root, 'yarn.lock'))) return 'yarn';
  if ((await exists(path.join(root, 'bun.lockb'))) || (await exists(path.join(root, 'bun.lock')))) return 'bun';
  return 'npm';
}

/** Inspects an Angular workspace and proposes gates. Reads files only. */
export async function detectAngularProject(root: string): Promise<AngularProject> {
  const pkg = (await readJsonFile<PackageJson>(path.join(root, 'package.json'))) ?? {};
  const ngJson = await readJsonFile<AngularJson>(path.join(root, 'angular.json'));
  const deps = { ...pkg.dependencies, ...pkg.devDependencies };
  const scripts = pkg.scripts ?? {};
  const angularVersion = deps['@angular/core'];
  const major = parseMajor(angularVersion);
  const packageManager = await detectPackageManager(root);
  const run = (script: string) => (packageManager === 'npm' ? `npm run ${script}` : `${packageManager} run ${script}`);
  const npx = packageManager === 'pnpm' ? 'pnpm exec' : packageManager === 'yarn' ? 'yarn' : packageManager === 'bun' ? 'bunx' : 'npx';

  const projects = Object.entries(ngJson?.projects ?? {});
  const app = projects.find(([, p]) => p.projectType === 'application') ?? projects[0];
  const defaultProject = ngJson?.defaultProject ?? app?.[0];
  const architect = app?.[1].architect ?? {};

  const testBuilder = architect.test?.builder ?? '';
  const testRunner: AngularProject['testRunner'] = testBuilder.includes('karma')
    ? 'karma'
    : testBuilder.includes('jest') || deps.jest
      ? 'jest'
      : testBuilder.includes('vitest') || testBuilder.includes('unit-test') || deps.vitest
        ? 'vitest'
        : testBuilder.includes('web-test-runner')
          ? 'web-test-runner'
          : architect.test || scripts.test
            ? 'unknown'
            : 'none';

  const hasPlaywrightConfig =
    (await exists(path.join(root, 'playwright.config.ts'))) || (await exists(path.join(root, 'playwright.config.js')));
  const e2eRunner: AngularProject['e2eRunner'] =
    deps['@playwright/test'] || deps.playwright || hasPlaywrightConfig ? 'playwright' : deps.cypress ? 'cypress' : 'none';

  const hasLint = Boolean(architect.lint || scripts.lint);
  const hasSsr = Boolean(deps['@angular/ssr'] || deps['@nguniversal/express-engine']);

  const gates: GateConfig[] = [];
  if (hasLint) {
    gates.push({ name: 'lint', command: scripts.lint ? run('lint') : `${npx} ng lint`, timeoutMs: 5 * 60_000 });
  }
  if (testRunner !== 'none') {
    let command: string;
    if (architect.test && testRunner === 'karma') command = `${npx} ng test --watch=false --browsers=ChromeHeadless`;
    else if (architect.test) command = `${npx} ng test --watch=false`;
    else command = run('test');
    gates.push({ name: 'test', command, timeoutMs: 15 * 60_000 });
  }
  if (architect.build || ngJson) {
    gates.push({ name: 'build', command: `${npx} ng build${defaultProject ? ` ${defaultProject}` : ''}`, timeoutMs: 15 * 60_000 });
  }

  const context: Record<string, string> = {
    framework: angularVersion ? `Angular ${angularVersion}` : 'Angular (version not found)',
    'package manager': packageManager,
    'test runner': testRunner,
  };
  if (e2eRunner !== 'none') {
    const version = deps['@playwright/test'] ?? deps.playwright ?? deps.cypress;
    context['e2e runner'] = `${e2eRunner === 'playwright' ? 'Playwright' : 'Cypress'}${version ? ` ${version}` : ''}`;
  }
  if (defaultProject) context['main project'] = defaultProject;
  if (hasSsr) context.ssr = 'yes (@angular/ssr)';
  if (deps.rxjs) context.rxjs = deps.rxjs;
  if (deps['@ngrx/store']) context.state = `NgRx ${deps['@ngrx/store']}`;
  if (deps['@ngrx/signals']) context['signal store'] = `@ngrx/signals ${deps['@ngrx/signals']}`;

  return {
    isAngular: Boolean(angularVersion || ngJson),
    ...(angularVersion ? { angularVersion } : {}),
    ...(major !== undefined ? { major } : {}),
    packageManager,
    testRunner,
    e2eRunner,
    hasLint,
    hasSsr,
    ...(defaultProject ? { defaultProject } : {}),
    gates,
    context,
  };
}
