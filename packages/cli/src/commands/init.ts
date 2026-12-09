import { access, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  DEFAULT_REVIEW,
  gitToplevel,
  loadProjectConfig,
  paths,
  saveProjectConfig,
  type ProjectConfig,
} from '@ske13/core';
import { RULE_PACK_ID, angularRules, detectAngularProject } from '@ske13/rules-angular';
import { loadSkillSet } from '../skills.js';
import { CliError, ui } from '../ui.js';

const PROJECT_RULES_TEMPLATE = `<!--
Project-specific rules for ske13 reviews. They are added to your personal Angular rules
(~/.ske13/rules/angular.md). This file lives outside the repository; your team never sees it.

Examples:
- [project/api-layer] HTTP calls go through services in src/app/core/api, never from components.
- [project/naming] Feature folders use kebab-case and export a single routes file.
-->
`;

const exists = (p: string) =>
  access(p).then(
    () => true,
    () => false,
  );

async function writeIfMissing(file: string, content: string): Promise<boolean> {
  if (await exists(file)) return false;
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, content, 'utf8');
  return true;
}

/** The Angular team's skills repository and its developer skill. */
export const ANGULAR_SKILLS_REPO = 'https://github.com/angular/skills';
const ANGULAR_SKILL = 'angular-developer';

export async function initCommand(opts: { personal?: boolean; team?: boolean; force?: boolean }): Promise<void> {
  if (opts.team) throw new CliError('team mode is not available yet; use `ske13 init --personal`');

  const root = await gitToplevel(process.cwd());
  if (!root) throw new CliError('not inside a git repository (ske13 reviews git changes)');

  const existing = await loadProjectConfig(root);
  if (existing && !opts.force) {
    ui.info(`Already set up: ${paths.projectConfig(root)}`);
    ui.info('Use --force to detect again and overwrite the config (your rules files are kept).');
    return;
  }

  const project = await detectAngularProject(root);
  if (!project.isAngular) ui.warn('No Angular found (no @angular/core or angular.json). Continuing with generic gates.');

  const config: ProjectConfig = {
    version: 1,
    name: path.basename(root),
    root,
    mode: 'personal',
    rulePack: RULE_PACK_ID,
    gates: project.gates,
    review: { ...DEFAULT_REVIEW },
    context: project.context,
  };
  const configFile = await saveProjectConfig(config);
  const wroteGlobal = await writeIfMissing(paths.globalRules(RULE_PACK_ID), angularRules(project.major));
  const wroteProject = await writeIfMissing(paths.projectRules(root), PROJECT_RULES_TEMPLATE);

  console.log();
  ui.ok(`ske13 set up for ${ui.bold(config.name)} in personal mode`);
  console.log(`  ${ui.dim('detected')}   ${Object.values(project.context).join(' · ')}`);
  console.log(`  ${ui.dim('gates')}      ${project.gates.map((g) => g.name).join(' → ') || '(none found)'}`);
  for (const g of project.gates) console.log(`             ${ui.dim(`${g.name}:`)} ${g.command}`);
  console.log(`  ${ui.dim('review')}     ${config.review.model}, fails on ${config.review.failOn}+`);
  console.log();
  console.log(`  ${ui.dim('config')}     ${configFile}`);
  console.log(`  ${ui.dim('your rules')} ${paths.globalRules(RULE_PACK_ID)}${wroteGlobal ? ui.green(' (new)') : ''}`);
  console.log(`  ${ui.dim('project')}    ${paths.projectRules(root)}${wroteProject ? ui.green(' (new)') : ''}`);
  console.log();
  ui.info(`Nothing was written inside ${root}.`);
  const skillSet = await loadSkillSet(root, true);
  if (project.isAngular && !skillSet.all.some((sk) => sk.name === ANGULAR_SKILL)) {
    ui.info(
      `Recommended: the Angular team's skill, so ske13 ask follows current Angular guidance:\n    ${ui.bold(`ske13 skills add ${ANGULAR_SKILLS_REPO} --only ${ANGULAR_SKILL}`)}`,
    );
  }
  ui.info('Next: `ske13 check` previews the cost; `ske13 auth` (once) then `ske13 check --dry-run=false` runs the AI review.');
}
