#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { Command } from 'commander';
import { askCommand } from './commands/ask.js';
import { authCommand } from './commands/auth.js';
import { checkCommand } from './commands/check.js';
import { configCommand } from './commands/config.js';
import { initCommand } from './commands/init.js';
import { DRY_RUN_FLAG, DRY_RUN_HELP, normalizeArgv, parseDryRun } from './dry-run.js';
import { reviewCommand } from './commands/review.js';
import {
  skillsAddCommand,
  skillsListCommand,
  skillsNewCommand,
  skillsPathCommand,
  skillsRemoveCommand,
  skillsShowCommand,
} from './commands/skills.js';
import { CliError, ui } from './ui.js';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string };

const program = new Command()
  .name('ske13')
  .description('AI agents with quality gates for Angular development')
  .version(pkg.version);

program
  .command('auth')
  .description('store your Anthropic API key in ~/.ske13 (never in a project)')
  .option('--status', 'show which credential ske13 will use')
  .option('--logout', 'remove the stored key')
  .action(authCommand);

program
  .command('init')
  .description('set up ske13 for the current repository')
  .option('--personal', 'personal mode: config and reports live in ~/.ske13, nothing is written in the repo (default)')
  .option('--team', 'team mode: committed config + CI (not available yet)')
  .option('-f, --force', 'detect again and overwrite the existing config')
  .action(initCommand);

program
  .command('check')
  .description('run quality gates and an AI review of your current changes')
  .option('-b, --base <ref>', 'compare against this ref (default: origin/HEAD, origin/main, origin/master, or HEAD)')
  .option('-s, --staged', 'review only staged changes')
  .option('--no-gates', 'skip lint/test/build gates')
  .option('--no-review', 'skip the AI review')
  .option(DRY_RUN_FLAG, DRY_RUN_HELP, parseDryRun, true)
  .option('--json', 'print the report as JSON')
  .action(async (flags) => {
    process.exitCode = await checkCommand(flags);
  });

program
  .command('review')
  .description('audit existing code in folders or files (no changes needed, no gates)')
  .argument('<paths...>', 'folders or files to review, e.g. src/app/transactions')
  .option(DRY_RUN_FLAG, DRY_RUN_HELP, parseDryRun, true)
  .option('--with-tests', 'include test files (*.spec.ts, *.test.ts, …)')
  .option('--max-chars <n>', 'character budget for file contents (default: review.maxDiffChars)', (v) => {
    const n = Number(v);
    if (!Number.isInteger(n) || n <= 0) throw new Error('--max-chars must be a positive integer');
    return n;
  })
  .option('--json', 'print the report as JSON')
  .action(async (reviewPaths: string[], flags) => {
    process.exitCode = await reviewCommand(reviewPaths, flags);
  });

program
  .command('ask')
  .description('ask a question; inside a repository the agent reads the code it needs to answer')
  .argument('<question...>', 'your question; quote it or just type it after ask')
  .option('-w, --with <paths...>', 'attach folders or files as context, e.g. src/app/cart')
  .option('--with-tests', 'include test files in --with (*.spec.ts, *.test.ts, …)')
  .option('--max-chars <n>', 'character budget for attached files (default: review.maxDiffChars)', (v) => {
    const n = Number(v);
    if (!Number.isInteger(n) || n <= 0) throw new Error('--max-chars must be a positive integer');
    return n;
  })
  .option('--no-tools', 'do not let the model read the repository (skills stay available)')
  .option('--max-tool-calls <n>', 'most file reads and searches before the model must answer (default: 25)', (v) => {
    const n = Number(v);
    if (!Number.isInteger(n) || n < 1 || n > 200) throw new Error('--max-tool-calls must be an integer from 1 to 200');
    return n;
  })
  .option(DRY_RUN_FLAG, 'show the estimated cost without calling the API; use --dry-run=false to ask', parseDryRun, true)
  .option('--raw', 'print the answer as plain markdown, without terminal formatting')
  .option('--json', 'print the answer (or the dry-run estimate) as JSON')
  .action(async (words: string[], flags) => {
    process.exitCode = await askCommand(words, flags);
  });

const skills = program
  .command('skills')
  .description('list the skills ske13 ask can load (built-in, personal, project)')
  .option('--json', 'print the list as JSON')
  .action(skillsListCommand);

skills
  .command('show')
  .description('print a skill')
  .argument('<name>')
  .option('--raw', 'print plain markdown')
  .action(skillsShowCommand);

skills
  .command('new')
  .description('create a skill from a template in ~/.ske13/skills (or the project folder with --project)')
  .argument('<name>', 'lowercase letters, digits and dashes, e.g. wallet-conventions')
  .option('--project', 'only for the current project')
  .action(skillsNewCommand);

skills
  .command('add')
  .description('install skills (folders with SKILL.md) from a git repository or folder; run again to update')
  .argument('<source>', 'e.g. https://github.com/angular/skills, a .../tree/<branch>/<path> URL, or a local folder')
  .option('--only <names...>', 'install only these skills')
  .option('--project', 'only for the current project')
  .option('--force', 'replace a skill of the same name installed from elsewhere')
  .action(skillsAddCommand);

skills
  .command('remove')
  .description('remove a personal (or, with --project, project) skill')
  .argument('<name>')
  .option('--project', 'remove from the current project')
  .action(skillsRemoveCommand);

skills.command('path').description('print the skill folders').action(skillsPathCommand);

program
  .command('config')
  .description('show this project’s ske13 config')
  .option('--path', 'print only the config file path')
  .action(configCommand);

program.parseAsync(normalizeArgv(process.argv.slice(2)), { from: 'user' }).catch((err: unknown) => {
  if (err instanceof CliError) ui.fail(err.message);
  else {
    ui.fail(err instanceof Error ? err.message : String(err));
    if (process.env.SKE13_DEBUG && err instanceof Error) console.error(err.stack);
  }
  process.exitCode = 2;
});
