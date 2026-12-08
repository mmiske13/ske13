import { maskKey, paths, removeCredentials, resolveAnthropicKey, saveAnthropicKey } from '@ske13/core';
import { readHidden } from '../prompt.js';
import { CliError, ui } from '../ui.js';

export async function authCommand(opts: { status?: boolean; logout?: boolean }): Promise<void> {
  if (opts.logout) {
    await removeCredentials();
    ui.ok(`Removed ${paths.credentials()}`);
    return;
  }

  if (opts.status) {
    const { apiKey, source } = await resolveAnthropicKey();
    if (source === 'env') ui.ok(`Using ANTHROPIC_API_KEY from the environment (${maskKey(apiKey!)})`);
    else if (source === 'ske13-credentials') ui.ok(`Using key from ${paths.credentials()} (${maskKey(apiKey!)})`);
    else ui.warn('No ske13 key stored. The Anthropic SDK will try its own credentials (e.g. `ant auth login`).');
    return;
  }

  console.log(ui.dim('Create a key at https://console.anthropic.com/settings/keys (Claude API billing, not a Claude.ai subscription).'));
  const key = await readHidden('Anthropic API key: ');
  if (!key) throw new CliError('no key entered');
  if (!key.startsWith('sk-ant-')) ui.warn('That does not look like an Anthropic key (expected "sk-ant-…"); saving anyway.');
  const file = await saveAnthropicKey(key);
  ui.ok(`Saved to ${file} (readable only by you)`);
}
