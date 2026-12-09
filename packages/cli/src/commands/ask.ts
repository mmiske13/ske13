import {
  actualCost,
  collectFiles,
  createRepoTools,
  DEFAULT_REVIEW,
  describeContext,
  estimateAskCost,
  estimateTokens,
  formatUsd,
  gitToplevel,
  loadProjectConfig,
  loadRules,
  type AskInput,
  type AskSkill,
  readSkillFile,
  type AskToolCall,
  type FileSelection,
  type ReviewSettings,
} from '@ske13/core';
import { angularRules, parseMajor } from '@ske13/rules-angular';
import { loadSkillSet } from '../skills.js';
import { DEFAULT_MAX_TOOL_CALLS } from '@ske13/provider-claude';
import { MarkdownRenderer } from '../markdown.js';
import { CliError, formatUsage, rule, spinner, ui } from '../ui.js';
import { providerFor } from './check.js';

export interface AskFlags {
  with?: string[];
  withTests?: boolean;
  maxChars?: number;
  /** false with --no-tools: answer from the question and attachments only. */
  tools?: boolean;
  maxToolCalls?: number;
  /** Print the answer as plain markdown instead of formatting it. */
  raw?: boolean;
  dryRun: boolean;
  json?: boolean;
}

const TOOL_VERB: Record<AskToolCall['tool'], string> = {
  list_files: 'list',
  search: 'search',
  read_file: 'read',
  load_skill: 'skill',
};

/** System prompt instructions plus message framing (and tool definitions), in tokens. */
const PROMPT_OVERHEAD_TOKENS = 1_200;

export async function askCommand(words: string[], flags: AskFlags): Promise<number> {
  const question = words.join(' ').trim();
  if (!question) throw new CliError('ask a question, e.g. ske13 ask "which architecture fits an ecommerce app?"');

  // Inside an initialized project the answer uses its settings, context and rules; anywhere else, defaults.
  const root = await gitToplevel(process.cwd());
  const config = root ? await loadProjectConfig(root) : undefined;
  const settings: ReviewSettings = config?.review ?? DEFAULT_REVIEW;
  const rules = config ? await loadRules(config, angularRules(parseMajor(config.context.framework))) : '';
  const projectContext = config ? describeContext(config) : '';

  let selection: FileSelection | undefined;
  if (flags.with?.length) {
    if (!root) throw new CliError('--with needs a git repository: run ske13 ask inside one');
    try {
      selection = await collectFiles(root, flags.with, {
        cwd: process.cwd(),
        maxChars: flags.maxChars ?? settings.maxDiffChars,
        withTests: flags.withTests,
      });
    } catch (err) {
      throw new CliError(err instanceof Error ? err.message : String(err));
    }
  }
  const files = selection?.files ?? [];

  const skillSet = await loadSkillSet(root, Boolean(config));
  const skills: AskSkill[] = skillSet.active.map((sk) => ({
    name: sk.name,
    description: sk.description,
    body: sk.body,
    files: sk.files,
    readFile: (rel: string) => readSkillFile(sk, rel),
  }));
  const skillChars = skills.reduce((n, sk) => n + sk.name.length + sk.description.length + 4, 0);

  // Inside a git repository the model may read the code itself, within a call limit and a read budget.
  const explore = Boolean(root) && flags.tools !== false;
  const maxToolCalls = flags.maxToolCalls ?? DEFAULT_MAX_TOOL_CALLS;
  const readBudget = settings.maxDiffChars;

  // Line numbers added in the prompt cost ~6 characters per line.
  const lines = files.reduce((n, f) => n + (f.content?.split('\n').length ?? 0), 0);
  const chars = (selection?.totalChars ?? 0) + lines * 6 + rules.length + projectContext.length + question.length + skillChars;
  const estimate = estimateTokens(chars) + PROMPT_OVERHEAD_TOKENS;
  const cost = estimateAskCost(
    settings.model,
    settings.effort,
    estimate,
    explore ? { maxToolCalls, readTokens: estimateTokens(readBudget) } : undefined,
    settings.pricing,
  );
  const quiet = Boolean(flags.json);

  if (!quiet) {
    console.log(ui.bold('ske13 ask'), ui.dim(config ? config.name : 'no project context (run ske13 init to add it)'));
    if (selection) {
      console.log(`  ${files.length} attached file(s), ${selection.totalChars.toLocaleString()} chars`);
      if (selection.excludedTests) console.log(ui.dim(`  ${selection.excludedTests} test file(s) left out (use --with-tests to include them)`));
      for (const s of selection.skipped.slice(0, 10)) console.log(ui.dim(`  skipped ${s.path}: ${s.reason}`));
      if (selection.skipped.length > 10) console.log(ui.dim(`  … and ${selection.skipped.length - 10} more skipped`));
    }
    console.log(
      explore
        ? `  reads the code itself: up to ${maxToolCalls} tool calls, ${readBudget.toLocaleString()} chars` + ui.dim(' (--no-tools to turn off)')
        : ui.dim(root ? '  no code reading (--no-tools)' : '  no code reading (not in a git repository)'),
    );
    console.log(
      skills.length
        ? `  skills: ${skills.map((sk) => sk.name).join(', ')}` + ui.dim(' (loaded only when relevant; ske13 skills)')
        : ui.dim('  no active skills (ske13 skills)'),
    );
    for (const p of skillSet.problems) ui.warn(`skipped skill ${p.file}: ${p.problem}`);
    console.log(
      `  ~${estimate.toLocaleString()} input tokens to start, estimated cost ${ui.bold(cost ? `≈ ${formatUsd(cost.low)}–${formatUsd(cost.high)}` : 'unknown')}` +
        ui.dim(` (${settings.model}, effort ${settings.effort})`),
    );
  }

  if (flags.dryRun) {
    if (quiet) {
      console.log(
        JSON.stringify(
          {
            question,
            project: config?.name ?? null,
            model: settings.model,
            explore: explore ? { maxToolCalls, readBudgetChars: readBudget } : null,
            skills: skills.map((sk) => sk.name),
            files: files.map((f) => f.path),
            skipped: selection?.skipped ?? [],
            estimatedInputTokens: estimate,
            estimatedCostUsd: cost ? { low: cost.low, high: cost.high } : null,
          },
          null,
          2,
        ),
      );
    } else {
      for (const f of files) console.log(ui.dim(`    ${f.path}`));
      ui.info(`Dry run: nothing was sent to the API. Add ${ui.bold('--dry-run=false')} to ask.`);
    }
    return 0;
  }

  const provider = await providerFor(settings.provider);
  if (!provider) throw new CliError(`no provider for "${settings.provider}"`);
  if (!provider.ask) throw new CliError(`provider "${provider.id}" does not support ske13 ask`);

  const repo = explore && root ? createRepoTools(root, { maxChars: readBudget }) : undefined;
  const input: AskInput = { question, files, rules, projectContext, repo, skills };
  if (!quiet) console.log();

  // Formatted markdown in an interactive terminal; the raw text when piped or with --raw.
  const pretty = !quiet && !flags.raw && Boolean(process.stdout.isTTY);
  const renderer = pretty
    ? new MarkdownRenderer({
        color: !process.env.NO_COLOR,
        width: Math.min(process.stdout.columns || 80, 100),
        write: (t) => process.stdout.write(t),
      })
    : undefined;

  // Progress: a spinner while the model thinks, a line per tool call, then a rule before the answer.
  const busy = spinner(explore ? 'thinking and reading the code…' : 'thinking…');
  let answering = false;
  const onToolCall = (call: AskToolCall) => {
    busy.stop();
    console.log(ui.dim(`  › ${TOOL_VERB[call.tool]} ${call.target}`));
    // Never draw the spinner over answer text that has already started.
    if (!answering) busy.start();
  };
  const onText = (text: string) => {
    if (!answering) {
      busy.stop();
      if (pretty) console.log(`${rule()}\n`);
      answering = true;
    }
    if (renderer) renderer.write(text);
    else process.stdout.write(text);
  };
  if (!quiet) busy.start();
  let result;
  try {
    result = await provider.ask(input, {
      model: settings.model,
      effort: settings.effort,
      maxToolCalls,
      onText: quiet ? undefined : onText,
      onToolCall: quiet ? undefined : onToolCall,
    });
  } finally {
    busy.stop();
  }
  result.costUsd = actualCost(result.model, result.usage, settings.pricing);

  if (quiet) {
    console.log(JSON.stringify({ question, ...result }, null, 2));
    return 0;
  }
  if (renderer) renderer.end();
  else if (!result.answer.endsWith('\n')) process.stdout.write('\n');
  console.log();
  if (pretty && answering) console.log(rule());
  if (result.truncated) {
    ui.warn(
      result.answer
        ? 'The answer may be incomplete: it hit the output or turn limit. Ask a narrower question.'
        : 'No answer: the run hit the turn limit. Ask a narrower question or raise --max-tool-calls.',
    );
  }
  const costText = result.costUsd !== undefined ? ` · cost ≈ ${formatUsd(result.costUsd)}` : '';
  const toolText = result.toolCalls.length ? ` · ${result.toolCalls.length} tool call(s) in ${result.turns} turns` : '';
  console.log(ui.dim(`${result.model} · ${formatUsage(result.usage)}${toolText}${costText}`));
  return 0;
}
