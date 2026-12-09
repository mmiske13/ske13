import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import type { BetaMessage } from '@anthropic-ai/sdk/resources/beta/messages';
import { betaZodTool } from '@anthropic-ai/sdk/helpers/beta/zod';
import type { AskInput, AskOptions, AskResult, AskSkill, AskToolCall, Finding, ReviewInput, ReviewOptions, ReviewProvider, ReviewResult, RepoTools } from '@ske13/core';
import { z } from 'zod';
import { buildAskMessage, buildAskSystemPrompt, buildSystemPrompt, buildUserMessage } from './prompt.js';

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

export class AskRefusedError extends Error {
  override name = 'AskRefusedError';
}

/** Room for a long answer plus thinking; streaming keeps a large cap clear of HTTP timeouts. */
const ASK_MAX_TOKENS = 64000;

/** Extra turns for loading skills and their reference files, which the tool-call limit does not count. */
const SKILL_TURN_ALLOWANCE = 8;

/** Repository tool calls before the model is told to answer. */
export const DEFAULT_MAX_TOOL_CALLS = 25;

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

    async ask(input: AskInput, opts: AskOptions): Promise<AskResult> {
      const toolCalls: AskToolCall[] = [];
      const maxToolCalls = opts.maxToolCalls ?? DEFAULT_MAX_TOOL_CALLS;
      const tools = [
        ...(input.repo ? repoTools(input.repo, toolCalls, maxToolCalls, opts.onToolCall) : []),
        ...(input.skills?.length ? [skillTool(input.skills, toolCalls, opts.onToolCall)] : []),
      ];
      const usage = { inputTokens: 0, outputTokens: 0, cacheReadInputTokens: 0, cacheCreationInputTokens: 0 };
      let turns = 0;
      let last: BetaMessage | undefined;

      const runner = client.beta.messages.toolRunner(
        {
          model: opts.model || DEFAULT_MODEL,
          max_tokens: ASK_MAX_TOKENS,
          betas: ['server-side-fallback-2026-07-01'],
          fallbacks: 'default',
          // Caches the conversation so far on every turn, so each tool round re-reads it at 0.1x.
          cache_control: { type: 'ephemeral' },
          thinking: { type: 'adaptive' },
          system: buildAskSystemPrompt(input.rules, { canExplore: Boolean(input.repo), skills: input.skills }),
          messages: [{ role: 'user', content: buildAskMessage(input) }],
          output_config: { effort: opts.effort },
          tools,
          // Hard stop a few turns past the soft limit the tools enforce.
          max_iterations: maxToolCalls + 3 + SKILL_TURN_ALLOWANCE,
          stream: true,
        },
        { signal: opts.signal },
      );

      for await (const messageStream of runner) {
        if (opts.onText) messageStream.on('text', opts.onText);
        const message = await messageStream.finalMessage();
        turns++;
        last = message;
        usage.inputTokens += message.usage.input_tokens;
        usage.outputTokens += message.usage.output_tokens;
        usage.cacheReadInputTokens += message.usage.cache_read_input_tokens ?? 0;
        usage.cacheCreationInputTokens += message.usage.cache_creation_input_tokens ?? 0;

        if (message.stop_reason === 'refusal') {
          const category = message.stop_details?.category ?? 'unspecified';
          throw new AskRefusedError(`the model declined to answer (category: ${category})`);
        }
        // A cut-off tool call can still look valid; never run it.
        if (message.stop_reason === 'max_tokens' && message.content.some((b) => b.type === 'tool_use')) {
          throw new Error('a tool call hit max_tokens; try a narrower question');
        }
      }
      if (!last) throw new Error('no response from the model');

      const answer = last.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('');
      if (!answer && last.stop_reason === 'max_tokens') {
        throw new Error('the answer hit max_tokens before any text; try a narrower question or fewer files');
      }
      return {
        answer,
        model: last.model,
        // max_tokens, or the turn limit ended the run while the model still wanted tools.
        truncated: last.stop_reason !== 'end_turn',
        toolCalls,
        turns,
        usage: {
          inputTokens: usage.inputTokens,
          outputTokens: usage.outputTokens,
          cacheReadInputTokens: usage.cacheReadInputTokens || undefined,
          cacheCreationInputTokens: usage.cacheCreationInputTokens || undefined,
        },
      };
    },
  };
}

/** The model's read-only view of the repository. Calls past the limit are answered with a stop notice. */
function repoTools(repo: RepoTools, calls: AskToolCall[], maxCalls: number, onToolCall?: AskOptions['onToolCall']) {
  const limited = async (call: AskToolCall, run: () => Promise<string>): Promise<string> => {
    if (calls.filter((c) => c.tool !== 'load_skill').length >= maxCalls) {
      return `Tool call limit (${maxCalls}) reached. Answer now with what you have found, and say what you could not check.`;
    }
    calls.push(call);
    onToolCall?.(call);
    return run();
  };

  return [
    betaZodTool({
      name: 'list_files',
      description:
        'List the folders (with file counts) and files directly inside a folder of the repository. ' +
        'Use it to find your way around, starting from the root ("") or a folder such as "src/app". ' +
        'Only files git tracks or would track are listed.',
      inputSchema: z.object({
        path: z.string().describe('Folder relative to the repository root; "" for the root.'),
      }),
      run: ({ path }) => limited({ tool: 'list_files', target: path || '.' }, () => repo.listFiles(path)),
    }),
    betaZodTool({
      name: 'search',
      description:
        'Search file contents with an extended regular expression (git grep -E) and get matching lines as ' +
        '"path:line:text". Use it to find where something is defined or used, e.g. "HttpInterceptorFn|canActivate". ' +
        'Returns at most 100 matches; narrow the pattern or path when there are more.',
      inputSchema: z.object({
        pattern: z.string().describe('Extended regular expression.'),
        path: z.string().optional().describe('Limit the search to this folder or file; omit for the whole repository.'),
        ignore_case: z.boolean().optional().describe('Case-insensitive match. Default false.'),
      }),
      run: ({ pattern, path, ignore_case }) =>
        limited({ tool: 'search', target: path ? `${pattern} in ${path}` : pattern }, () =>
          repo.search(pattern, { path, ignoreCase: ignore_case }),
        ),
    }),
    betaZodTool({
      name: 'read_file',
      description:
        'Read a text file of the repository with line numbers. Returns up to 400 lines by default (1000 at most); ' +
        'use offset to continue a long file. Files that commonly hold secrets (.env, keys) are not readable.',
      inputSchema: z.object({
        path: z.string().describe('File path relative to the repository root.'),
        offset: z.number().int().min(1).optional().describe('First line to read, 1-based. Default 1.'),
        limit: z.number().int().min(1).max(1000).optional().describe('Number of lines. Default 400.'),
      }),
      run: ({ path, offset, limit }) =>
        limited({ tool: 'read_file', target: path }, () => repo.readFile(path, { offset, limit })),
    }),
  ];
}

/** Most characters of skill reference files one question may load. */
const MAX_SKILL_REFERENCE_CHARS = 120_000;

/**
 * Loads a skill's guidance, or one of its reference files. Not counted against the tool-call
 * limit; each skill and file is returned once, and reference files share a character budget.
 */
function skillTool(skills: AskSkill[], calls: AskToolCall[], onToolCall?: AskOptions['onToolCall']) {
  const loaded = new Set<string>();
  let referenceChars = 0;
  return betaZodTool({
    name: 'load_skill',
    description:
      'Load the guidance of one of the skills listed in the system prompt. Load a skill before answering ' +
      'whenever its description matches the question (for example before writing or reviewing tests). ' +
      'Without "file" it returns the skill itself, which may list reference files; pass "file" to read one ' +
      'of those (only the ones the question needs). Each skill and file is returned once.',
    inputSchema: z.object({
      name: z.string().describe('Skill name exactly as listed.'),
      file: z.string().optional().describe('A reference file of the skill, as listed or linked in it, e.g. "references/testing.md".'),
    }),
    run: async ({ name, file }) => {
      const skill = skills.find((s) => s.name === name);
      if (!skill) return `Error: no skill named "${name}". Available: ${skills.map((s) => s.name).join(', ')}`;
      const key = file ? `${name}/${file.replace(/^\.\//, '')}` : name;
      if (loaded.has(key)) return `"${key}" is already loaded above in this conversation.`;

      if (!file) {
        loaded.add(key);
        const call: AskToolCall = { tool: 'load_skill', target: name };
        calls.push(call);
        onToolCall?.(call);
        const refs = skill.files.length ? `\n\n---\nReference files of this skill (load with file=...):\n${skill.files.map((f) => `- ${f}`).join('\n')}` : '';
        return `# Skill: ${skill.name}\n\n${skill.body}${refs}`;
      }

      if (referenceChars >= MAX_SKILL_REFERENCE_CHARS) {
        return 'The skill reference budget for this question is used up. Answer with what you have loaded.';
      }
      let text: string;
      try {
        text = await skill.readFile(file);
      } catch (err) {
        return `Error: ${err instanceof Error ? err.message : String(err)}`;
      }
      loaded.add(key);
      const call: AskToolCall = { tool: 'load_skill', target: key };
      calls.push(call);
      onToolCall?.(call);
      const room = MAX_SKILL_REFERENCE_CHARS - referenceChars;
      const out = text.length > room ? `${text.slice(0, room)}\n… (cut: skill reference budget reached)` : text;
      referenceChars += out.length;
      return `# ${key}\n\n${out}`;
    },
  });
}
