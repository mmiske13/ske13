import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { paths } from './paths.js';
import {
  addSkills,
  createSkill,
  loadSkillsFromDir,
  missingRequirements,
  parseSkill,
  parseSkillSource,
  readSkillFile,
  removeSkill,
  resolveSkills,
} from './skills.js';

const skill = (name: string, extra = '', body = 'Guidance.') =>
  `---\nname: ${name}\ndescription: About ${name}\n${extra}---\n\n${body}\n`;

describe('parseSkill', () => {
  it('reads name, description, inline and block requires lists', () => {
    const a = parseSkill(skill('ngrx', 'requires: ["@ngrx/store|@ngrx/signals"]\n'), '/x/ngrx.md', 'built-in');
    expect(a).toMatchObject({ name: 'ngrx', description: 'About ngrx', requires: ['@ngrx/store|@ngrx/signals'], body: 'Guidance.' });
    const b = parseSkill(skill('pw', 'requires:\n  - "@playwright/test"\n  - "@angular/core"\n'), '/x/pw.md', 'built-in');
    expect(b.requires).toEqual(['@playwright/test', '@angular/core']);
  });

  it('reads Agent Skills frontmatter with nested metadata and folded descriptions', () => {
    const text = [
      '---',
      'name: angular-developer',
      'description: >-',
      '  Generates Angular code',
      '  and gives guidance.',
      'license: MIT',
      'metadata:',
      '  author: Someone',
      "  version: '1.0'",
      '---',
      'Read [x](references/x.md).',
    ].join('\n');
    const sk = parseSkill(text, '/s/angular-developer/SKILL.md', 'personal', 'angular-developer');
    expect(sk).toMatchObject({ name: 'angular-developer', description: 'Generates Angular code and gives guidance.', requires: [] });
  });

  it('rejects files without frontmatter, a bad name, a name that differs from the file, or no body', () => {
    expect(() => parseSkill('# just text', '/x/a.md', 'personal')).toThrow(/frontmatter/);
    expect(() => parseSkill(skill('Bad_Name'), '/x/Bad_Name.md', 'personal')).toThrow(/lowercase/);
    expect(() => parseSkill(skill('one'), '/x/two.md', 'personal')).toThrow(/does not match/);
    expect(() => parseSkill(skill('one', '', ''), '/x/one.md', 'personal')).toThrow(/no text/);
  });
});

describe('missingRequirements', () => {
  it('needs every entry, and an entry with | needs any one alternative', () => {
    const deps = new Set(['@angular/core', '@ngrx/signals']);
    expect(missingRequirements(['@angular/core', '@ngrx/store|@ngrx/signals'], deps)).toEqual([]);
    expect(missingRequirements(['@playwright/test|playwright'], deps)).toEqual(['@playwright/test|playwright']);
  });
});

describe('resolveSkills', () => {
  let home: string;
  let prevHome: string | undefined;
  beforeEach(async () => {
    prevHome = process.env.SKE13_HOME;
    home = await mkdtemp(path.join(tmpdir(), 'ske13-home-'));
    process.env.SKE13_HOME = home;
  });
  afterEach(() => {
    if (prevHome === undefined) delete process.env.SKE13_HOME;
    else process.env.SKE13_HOME = prevHome;
  });

  it('applies project > personal > built-in and activation from package.json', async () => {
    const builtIn = await mkdtemp(path.join(tmpdir(), 'ske13-builtin-'));
    await writeFile(path.join(builtIn, 'testing.md'), skill('testing', '', 'built-in text'));
    await writeFile(path.join(builtIn, 'ngrx.md'), skill('ngrx', 'requires: ["@ngrx/store"]\n'));
    await writeFile(path.join(builtIn, 'broken.md'), 'no frontmatter');

    const root = await mkdtemp(path.join(tmpdir(), 'ske13-proj-'));
    await writeFile(path.join(root, 'package.json'), JSON.stringify({ dependencies: { '@angular/core': '20' } }));

    await mkdir(paths.globalSkillsDir(), { recursive: true });
    await writeFile(path.join(paths.globalSkillsDir(), 'testing.md'), skill('testing', '', 'personal text'));
    await mkdir(paths.projectSkillsDir(root), { recursive: true });
    await writeFile(path.join(paths.projectSkillsDir(root), 'testing.md'), skill('testing', '', 'project text'));
    await writeFile(path.join(paths.projectSkillsDir(root), 'wallet.md'), skill('wallet'));

    const set = await resolveSkills({ builtInDirs: [builtIn], root, hasProject: true });
    const testing = set.all.find((s) => s.name === 'testing')!;
    expect(testing).toMatchObject({ source: 'project', body: 'project text', overrides: ['built-in', 'personal'], active: true });
    expect(set.all.find((s) => s.name === 'ngrx')).toMatchObject({ active: false, reason: 'needs @ngrx/store' });
    expect(set.active.map((s) => s.name)).toEqual(['testing', 'wallet']);
    expect(set.problems).toHaveLength(1);

    const outside = await resolveSkills({ builtInDirs: [builtIn] });
    expect(outside.all.find((s) => s.name === 'testing')!.source).toBe('personal');
    expect(outside.all.some((s) => s.name === 'wallet')).toBe(false);
  });

  it('creates a template that parses, and never overwrites', async () => {
    const file = await createSkill('team-conventions', { project: false });
    expect(file).toBe(path.join(paths.globalSkillsDir(), 'team-conventions.md'));
    const set = await resolveSkills({ builtInDirs: [] });
    expect(set.problems).toEqual([]);
    expect(set.active.map((s) => s.name)).toEqual(['team-conventions']);
    await expect(createSkill('team-conventions', { project: false })).rejects.toThrow(/already exists/);
    await expect(createSkill('Bad Name', { project: false })).rejects.toThrow(/not a valid skill name/);
  });
});

async function makeSkillRepo(): Promise<string> {
  const repo = await mkdtemp(path.join(tmpdir(), 'ske13-skillrepo-'));
  const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, stdio: 'pipe' });
  git('init', '-q', '-b', 'main');
  await mkdir(path.join(repo, 'angular-developer/references'), { recursive: true });
  await writeFile(
    path.join(repo, 'angular-developer/SKILL.md'),
    '---\nname: angular-developer\ndescription: Angular guidance\nmetadata:\n  version: 1\n---\nRead references/testing.md for tests.\n',
  );
  await writeFile(path.join(repo, 'angular-developer/references/testing.md'), '# Testing\nUse Vitest.\n');
  await writeFile(path.join(repo, 'angular-developer/logo.png'), Buffer.from([0, 1, 2]));
  await mkdir(path.join(repo, 'angular-new-app'));
  await writeFile(path.join(repo, 'angular-new-app/SKILL.md'), '---\nname: angular-new-app\ndescription: New apps\n---\nRun ng new.\n');
  await writeFile(path.join(repo, 'README.md'), '# skills\n');
  git('add', '.');
  git('-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '-m', 'skills');
  return repo;
}

describe('folder skills', () => {
  let prevHome: string | undefined;
  beforeEach(async () => {
    prevHome = process.env.SKE13_HOME;
    process.env.SKE13_HOME = await mkdtemp(path.join(tmpdir(), 'ske13-home-'));
  });
  afterEach(() => {
    if (prevHome === undefined) delete process.env.SKE13_HOME;
    else process.env.SKE13_HOME = prevHome;
  });

  it('loads SKILL.md folders with their text reference files, and reads only listed files', async () => {
    const repo = await makeSkillRepo();
    await symlink('/etc/hosts', path.join(repo, 'angular-developer/references/link.md'));
    const { skills, problems } = await loadSkillsFromDir(repo, 'personal');
    expect(problems).toEqual([]);
    const dev = skills.find((s) => s.name === 'angular-developer')!;
    expect(dev.files).toEqual(['references/testing.md']);
    expect(await readSkillFile(dev, 'references/testing.md')).toContain('Use Vitest.');
    expect(await readSkillFile(dev, './references/testing.md')).toContain('Use Vitest.');
    await expect(readSkillFile(dev, '../angular-new-app/SKILL.md')).rejects.toThrow(/not a file of the skill/);
    await expect(readSkillFile(dev, 'references/link.md')).rejects.toThrow(/not a file of the skill/);
  });

  it('adds from a git repository, filters with only, updates on re-add, and removes', async () => {
    const repo = await makeSkillRepo();
    const source = `file://${repo}`;
    const first = await addSkills(source, { project: false, only: ['angular-developer', 'missing-one'] });
    expect(first.installed.map((s) => s.name)).toEqual(['angular-developer']);
    expect(first.skipped).toEqual([{ name: 'missing-one', reason: 'not found in the source' }]);
    expect(first.commit).toMatch(/^[0-9a-f]{40}$/);

    const set = await resolveSkills({ builtInDirs: [] });
    expect(set.active.map((s) => s.name)).toEqual(['angular-developer']);
    expect(set.all[0]).toMatchObject({ origin: source, files: ['references/testing.md'] });

    const again = await addSkills(source, { project: false, only: ['angular-developer'] });
    expect(again.installed).toEqual([expect.objectContaining({ name: 'angular-developer', replaced: true })]);

    await createSkill('angular-new-app', { project: false });
    const clash = await addSkills(source, { project: false });
    expect(clash.skipped.map((s) => s.name)).toEqual(['angular-new-app']);
    expect((await addSkills(source, { project: false, force: true })).installed.map((s) => s.name)).toContain('angular-new-app');

    const removed = await removeSkill('angular-developer', { project: false });
    expect(removed).toMatch(/angular-developer$/);
    const sources = JSON.parse(await readFile(path.join(paths.globalSkillsDir(), '.sources.json'), 'utf8'));
    expect(sources['angular-developer']).toBeUndefined();
    await expect(removeSkill('angular-developer', { project: false })).rejects.toThrow(/no personal skill/);
  });

  it('understands GitHub URLs, tree URLs and local folders', () => {
    expect(parseSkillSource('https://github.com/angular/skills')).toEqual({ kind: 'git', url: 'https://github.com/angular/skills.git' });
    expect(parseSkillSource('https://github.com/acme/repo/tree/dev/skills/team')).toEqual({
      kind: 'git',
      url: 'https://github.com/acme/repo.git',
      ref: 'dev',
      subdir: 'skills/team',
    });
    expect(parseSkillSource('./my-skills')).toMatchObject({ kind: 'local' });
  });
});
