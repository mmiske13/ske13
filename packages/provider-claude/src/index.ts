import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import type { Finding, ReviewInput, ReviewOptions, ReviewProvider, ReviewResult } from '@ske13/core';
import { z } from 'zod';
import { buildSystemPrompt, buildUserMessage } from './prompt.js';

export const DEFAULT_MODEL = 'claude-opus-5-5';

const ReviewSchema = z.object({
  summary: z.string(),
  findings: z.array(
    z.object({
      severity: z.enum(['info', 'minor', 'major', 'blocker']),
      rule: z.string(),
      file: z.string(),
      line: z.number().int().nullable(),
      message: z.string(),
      suggestion: z.string().nullable(),
    }),
  ),
});

export class ReviewRefusedError extends Error {
  override name = 'ReviewRefusedError';
}

export interface ClaudeProviderOptions {
  /** Explicit key; when omitted the SDK resolves ANTHROPIC_API_KEY or an `ant auth login` profile. */
  apiKey?: string;
  client?: Anthropic;
}

export function createClaudeProvider(options: ClaudeProviderOptions = {}): ReviewProvider {
  const client = options.client ?? new Anthropic(options.apiKey ? { apiKey: options.apiKey } : {});

  return {
    id: 'claude',
    async review(input: ReviewInput, opts: ReviewOptions): Promise<ReviewResult> {
      const response = await client.beta.messages.parse(
        {
          model: opts.model || DEFAULT_MODEL,
          max_tokens: 16000,
          // On a safety decline, the API re-runs the request on a suitable fallback model.
          betas: ['server-side-fallback-2026-07-01'],
          fallbacks: 'default',
          cache_control: { type: 'ephemeral' },
          system: buildSystemPrompt(input.rules),
          messages: [{ role: 'user', content: buildUserMessage(input) }],
          output_config: { effort: opts.effort, format: zodOutputFormat(ReviewSchema) },
        },
        { signal: opts.signal },
      );

      if (response.stop_reason === 'refusal') {
        const category = response.stop_details?.category ?? 'unspecified';
        throw new ReviewRefusedError(`the model declined to review this change (category: ${category})`);
      }
      if (response.stop_reason === 'max_tokens') {
        throw new Error('review output hit max_tokens; try a smaller diff (--base or --staged)');
      }
      const parsed = response.parsed_output;
      if (!parsed) throw new Error('review response did not match the expected schema');

      const findings: Finding[] = parsed.findings.map((f) => ({
        severity: f.severity,
        rule: f.rule,
        file: f.file,
        message: f.message,
        ...(f.line != null ? { line: f.line } : {}),
        ...(f.suggestion ? { suggestion: f.suggestion } : {}),
      }));

      return {
        summary: parsed.summary,
        findings,
        model: response.model,
        usage: {
          inputTokens: response.usage.input_tokens,
          outputTokens: response.usage.output_tokens,
          cacheReadInputTokens: response.usage.cache_read_input_tokens ?? undefined,
          cacheCreationInputTokens: response.usage.cache_creation_input_tokens ?? undefined,
        },
      };
    },
  };
}
