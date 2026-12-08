import { Command } from 'commander';
import { describe, expect, it } from 'vitest';
import { DRY_RUN_FLAG, normalizeArgv, parseDryRun } from './dry-run.js';

function parse(args: string[]): { dryRun: boolean; paths: string[] } {
  let seen: { dryRun: boolean; paths: string[] } | undefined;
  const program = new Command().exitOverride().configureOutput({ writeErr: () => {} });
  program
    .command('review')
    .exitOverride()
    .argument('<paths...>')
    .option(DRY_RUN_FLAG, '', parseDryRun, true)
    .action((paths: string[], flags: { dryRun: boolean }) => {
      seen = { dryRun: flags.dryRun, paths };
    });
  program.parse(normalizeArgv(['review', ...args]), { from: 'user' });
  return seen!;
}

describe('--dry-run', () => {
  it('is on by default', () => {
    expect(parse(['src'])).toEqual({ dryRun: true, paths: ['src'] });
  });

  it('is turned off only by --dry-run=false', () => {
    expect(parse(['src', '--dry-run=false'])).toEqual({ dryRun: false, paths: ['src'] });
    expect(parse(['--dry-run=false', 'src'])).toEqual({ dryRun: false, paths: ['src'] });
  });

  it('does not swallow a path after a bare flag', () => {
    expect(parse(['--dry-run', 'src'])).toEqual({ dryRun: true, paths: ['src'] });
  });

  it('rejects other values instead of spending tokens', () => {
    expect(() => parse(['src', '--dry-run=no'])).toThrow(/invalid --dry-run value/);
    expect(() => parse(['src', '--dry-run='])).toThrow();
  });
});
