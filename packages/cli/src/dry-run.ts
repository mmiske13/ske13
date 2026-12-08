/**
 * Commands that spend tokens are dry runs unless the user passes --dry-run=false.
 * Anything other than an explicit "false" or "true" is an error, so a typo never spends money.
 */
export const DRY_RUN_FLAG = '--dry-run [boolean]';
export const DRY_RUN_HELP = 'preview files and cost without calling the API; use --dry-run=false to run the AI review';

export function parseDryRun(value: string): boolean {
  if (value === 'true') return true;
  if (value === 'false') return false;
  throw new Error(`invalid --dry-run value "${value}": use --dry-run=false or --dry-run=true`);
}

/**
 * A bare --dry-run means true. Rewriting it keeps it from swallowing the next argument,
 * so `ske13 review --dry-run src/app` still treats src/app as a path.
 */
export function normalizeArgv(argv: string[]): string[] {
  return argv.map((arg) => (arg === '--dry-run' ? '--dry-run=true' : arg));
}
