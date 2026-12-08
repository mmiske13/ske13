#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { Command } from 'commander';
import { authCommand } from './commands/auth.js';
import { checkCommand } from './commands/check.js';
import { configCommand } from './commands/config.js';
import { initCommand } from './commands/init.js';
import { DRY_RUN_FLAG, DRY_RUN_HELP, normalizeArgv, parseDryRun } from './dry-run.js';
import { reviewCommand } from './commands/review.js';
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
