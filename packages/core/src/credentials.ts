import { rm } from 'node:fs/promises';
import { readJson, writeJson } from './config.js';
import { paths } from './paths.js';

interface CredentialsFile {
  anthropicApiKey?: string;
}

export type CredentialSource = 'env' | 'ske13-credentials' | 'sdk-default';

/** Resolution order: ANTHROPIC_API_KEY env → ~/.ske13/credentials.json → SDK default (e.g. `ant auth login`). */
export async function resolveAnthropicKey(): Promise<{ apiKey?: string; source: CredentialSource }> {
  if (process.env.ANTHROPIC_API_KEY) return { apiKey: process.env.ANTHROPIC_API_KEY, source: 'env' };
  const file = await readJson<CredentialsFile>(paths.credentials());
  if (file?.anthropicApiKey) return { apiKey: file.anthropicApiKey, source: 'ske13-credentials' };
  return { source: 'sdk-default' };
}

export async function saveAnthropicKey(apiKey: string): Promise<string> {
  const file = paths.credentials();
  await writeJson(file, { anthropicApiKey: apiKey } satisfies CredentialsFile, 0o600);
  return file;
}

export async function removeCredentials(): Promise<void> {
  await rm(paths.credentials(), { force: true });
}

export function maskKey(key: string): string {
  return key.length <= 12 ? '****' : `${key.slice(0, 7)}…${key.slice(-4)}`;
}
