import { addSkills, createSkill, gitToplevel, loadProjectConfig, paths, removeSkill, type SkillWithStatus } from '@ske13/core';
import { MarkdownRenderer } from '../markdown.js';
import { loadSkillSet } from '../skills.js';
import { CliError, ui } from '../ui.js';

async function context(): Promise<{ root?: string; hasProject: boolean }> {
  const root = await gitToplevel(process.cwd());
  const hasProject = root ? Boolean(await loadProjectConfig(root)) : false;
  return { root, hasProject };
}

const SOURCE_LABEL: Record<SkillWithStatus['source'], string> = {
  'built-in': 'built-in',
  personal: 'personal',
  project: 'project',
};

export async function skillsListCommand(flags: { json?: boolean }): Promise<void> {
  const { root, hasProject } = await context();
  const set = await loadSkillSet(root, hasProject);

  if (flags.json) {
    console.log(
      JSON.stringify(
        set.all.map(({ body: _b, ...s }) => s),
        null,
        2,
      ),
    );
    return;
  }

  console.log(ui.bold('ske13 skills'), ui.dim(hasProject ? 'for this project' : root ? 'project not set up (ske13 init)' : 'outside a project'));
  if (!set.all.length) ui.info('No skills found.');
  const width = Math.max(...set.all.map((s) => s.name.length), 4);
  for (const s of set.all) {
    const mark = s.active ? ui.green('●') : ui.dim('○');
    const name = s.active ? ui.bold(s.name.padEnd(width)) : ui.dim(s.name.padEnd(width));
    const source = ui.dim(SOURCE_LABEL[s.source].padEnd(8));
    const note = s.active ? '' : ui.yellow(`  off: ${s.reason}`);
    const over = s.overrides.length ? ui.dim(`  (replaces ${s.overrides.join(', ')})`) : '';
    const desc = s.description.length > 110 ? `${s.description.slice(0, 107)}…` : s.description;
    const extra = [s.files.length ? `${s.files.length} reference files` : '', s.origin ? `from ${s.origin}` : ''].filter(Boolean).join(', ');
    console.log(`  ${mark} ${name}  ${source}  ${desc}${note}${over}${extra ? ui.dim(`  (${extra})`) : ''}`);
  }
  for (const p of set.problems) ui.warn(`skipped ${p.file}: ${p.problem}`);
  console.log();
  console.log(ui.dim(`  ske13 skills show <name> · new <name> · add <source> · remove <name> · path`));
}

export async function skillsShowCommand(name: string, flags: { raw?: boolean }): Promise<void> {
  const { root, hasProject } = await context();
  const set = await loadSkillSet(root, hasProject);
  const skill = set.all.find((s) => s.name === name);
  if (!skill) throw new CliError(`no skill named "${name}"; run ske13 skills to list them`);

  console.log(ui.dim(`${skill.source} · ${skill.file}${skill.active ? '' : ` · off: ${skill.reason}`}`));
  console.log(ui.dim(skill.description));
  if (skill.files.length) console.log(ui.dim(`reference files: ${skill.files.join(', ')}`));
  console.log();
  if (flags.raw || !process.stdout.isTTY) {
    console.log(skill.body);
    return;
  }
  const r = new MarkdownRenderer({
    color: !process.env.NO_COLOR,
    width: Math.min(process.stdout.columns || 80, 100),
    write: (t) => process.stdout.write(t),
  });
  r.write(skill.body);
  r.end();
}

export async function skillsNewCommand(name: string, flags: { project?: boolean }): Promise<void> {
  const { root, hasProject } = await context();
  if (flags.project && !hasProject) {
    throw new CliError('--project needs a project set up with ske13 init; run it inside that repository');
  }
  let file: string;
  try {
    file = await createSkill(name, { root, project: Boolean(flags.project) });
  } catch (err) {
    throw new CliError(err instanceof Error ? err.message : String(err));
  }
  ui.ok(`Created ${file}`);
  console.log(ui.dim('  Edit the description and the guidance; ske13 ask picks it up on the next question.'));
}

export async function skillsPathCommand(): Promise<void> {
  const { root, hasProject } = await context();
  console.log(`personal  ${paths.globalSkillsDir()}`);
  if (root && hasProject) console.log(`project   ${paths.projectSkillsDir(root)}`);
  else console.log(ui.dim('project   (run inside a repository set up with ske13 init)'));
}

export async function skillsAddCommand(source: string, flags: { project?: boolean; only?: string[]; force?: boolean }): Promise<void> {
  const { root, hasProject } = await context();
  if (flags.project && !hasProject) {
    throw new CliError('--project needs a project set up with ske13 init; run it inside that repository');
  }
  ui.info(`Fetching skills from ${source}…`);
  let result;
  try {
    result = await addSkills(source, { root, project: Boolean(flags.project), only: flags.only, force: flags.force });
  } catch (err) {
    throw new CliError(err instanceof Error ? err.message : String(err));
  }
  for (const s of result.installed) ui.ok(`${s.replaced ? 'Updated' : 'Added'} ${ui.bold(s.name)} ${ui.dim(s.dir)}`);
  for (const s of result.skipped) ui.warn(`Skipped ${s.name}: ${s.reason}`);
  if (result.commit) console.log(ui.dim(`  commit ${result.commit.slice(0, 12)}`));
  if (!result.installed.length) throw new CliError('no skills were installed');
  console.log(ui.dim('  Skills are instructions the agent follows: add them only from sources you trust.'));
  console.log(ui.dim(`  Run the same command again to update them; ske13 skills remove <name> to remove one.`));
}

export async function skillsRemoveCommand(name: string, flags: { project?: boolean }): Promise<void> {
  const { root, hasProject } = await context();
  if (flags.project && !hasProject) throw new CliError('--project needs a project set up with ske13 init');
  try {
    ui.ok(`Removed ${await removeSkill(name, { root, project: Boolean(flags.project) })}`);
  } catch (err) {
    throw new CliError(err instanceof Error ? err.message : String(err));
  }
}
