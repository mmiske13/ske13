import { readFile } from 'node:fs/promises';
import { gitToplevel, paths } from '@ske13/core';
import { CliError, ui } from '../ui.js';

export async function configCommand(opts: { path?: boolean }): Promise<void> {
  const root = await gitToplevel(process.cwd());
  if (!root) throw new CliError('not inside a git repository');
  const file = paths.projectConfig(root);
  if (opts.path) {
    console.log(file);
    return;
  }
  try {
    console.log(ui.dim(`# ${file}`));
    console.log(await readFile(file, 'utf8'));
  } catch {
    throw new CliError('this project is not set up yet; run `ske13 init --personal` first');
  }
}
