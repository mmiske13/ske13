import { estimateCost, estimateTokens, formatUsd, loadProjectConfig, loadRules, gitToplevel, resolveAnthropicKey, runCheck, saveReport, severityRank, type CheckReport, type ReviewProvider } from '@ske13/core';
import { createClaudeProvider } from '@ske13/provider-claude';
import { angularRules, parseMajor } from '@ske13/rules-angular';
import { CliError, ui } from '../ui.js';

export interface CheckFlags {
  base?: string;
  staged?: boolean;
  gates?: boolean;
  review?: boolean;
  dryRun: boolean;
  json?: boolean;
}

export async function providerFor(id: string): Promise<ReviewProvider | undefined> {
  if (id !== 'claude') return undefined;
  const { apiKey } = await resolveAnthropicKey();
  return createClaudeProvider(apiKey ? { apiKey } : {});
}

export function printSummary(report: CheckReport, reportPath: string): void {
  console.log();
  if (report.review.status === 'done') {
    const { result } = report.review;
    console.log(ui.bold('Review'), ui.dim(`(${result.model})`));
    console.log(`  ${result.summary}`);
    const sorted = [...result.findings].sort((a, b) => severityRank(b.severity) - severityRank(a.severity));
    for (const f of sorted) {
      const sev = f.severity === 'blocker' || f.severity === 'major' ? ui.red(f.severity) : f.severity === 'minor' ? ui.yellow(f.severity) : ui.dim(f.severity);
      console.log(`  ${sev.padEnd(8)} ${ui.cyan(`${f.file}${f.line ? `:${f.line}` : ''}`)} ${ui.dim(f.rule)}`);
      console.log(`           ${f.message}`);
      if (f.suggestion) console.log(`           ${ui.dim('→ ' + f.suggestion.split('\n')[0])}`);
    }
    if (!sorted.length) ui.ok('No findings');
    const u = result.usage;
    const cost = result.costUsd !== undefined ? ` · cost ≈ ${formatUsd(result.costUsd)}` : '';
    console.log(ui.dim(`  tokens: in ${u.inputTokens}, out ${u.outputTokens}${u.cacheReadInputTokens ? `, cache read ${u.cacheReadInputTokens}` : ''}${cost}${report.review.truncated ? ' · input truncated to fit budget' : ''}`));
  } else if (report.review.status === 'skipped') {
    ui.info(`Review skipped: ${report.review.reason}`);
  } else {
    ui.fail(`Review error: ${report.review.error}`);
  }

  console.log();
  if (report.passed) ui.ok(ui.bold(`PASSED in ${ui.secs(report.durationMs)}`));
  else ui.fail(ui.bold(`FAILED: ${report.failReasons.join('; ')}`));
  console.log(ui.dim(`  report: ${reportPath}`));
}

function printPreview(
  report: CheckReport,
  tokens: number,
  cost: ReturnType<typeof estimateCost>,
  model: string,
  reportPath: string,
): void {
  const preview = report.preview!;
  console.log();
  console.log(ui.bold('Review preview'), ui.dim(`(against ${report.base})`));
  console.log(`  ${preview.files.length} changed file(s), ~${tokens.toLocaleString()} input tokens${preview.truncated ? ', truncated to fit budget' : ''}`);
  console.log(
    `  estimated cost ${ui.bold(cost ? `≈ ${formatUsd(cost.low)}–${formatUsd(cost.high)}` : 'unknown')} ${ui.dim(`(${model})`)}`,
  );
  for (const f of preview.files.slice(0, 30)) console.log(ui.dim(`    ${f}`));
  if (preview.files.length > 30) console.log(ui.dim(`    … and ${preview.files.length - 30} more`));
  console.log();
  if (!report.passed) ui.fail(ui.bold(`FAILED: ${report.failReasons.join('; ')}`));
  ui.info(`Dry run: nothing was sent to the API. Add ${ui.bold('--dry-run=false')} to run the AI review.`);
  console.log(ui.dim(`  report: ${reportPath}`));
}

export async function checkCommand(flags: CheckFlags): Promise<number> {
  const root = await gitToplevel(process.cwd());
  if (!root) throw new CliError('not inside a git repository');
  const config = await loadProjectConfig(root);
  if (!config) throw new CliError('this project is not set up yet; run `ske13 init --personal` first');

  const rules = await loadRules(config, angularRules(parseMajor(config.context.framework)));
  // A dry run never creates a provider, so it needs no credentials and cannot spend tokens.
  const provider = flags.dryRun || flags.review === false ? undefined : await providerFor(config.review.provider);
  const quiet = Boolean(flags.json);

  if (!quiet) console.log(ui.bold(`ske13 check · ${config.name}`));
  const report = await runCheck(config, {
    base: flags.base,
    staged: flags.staged,
    runGates: flags.gates,
    runReview: flags.review,
    dryRun: flags.dryRun,
    rules,
    provider,
    events: quiet
      ? {}
      : {
          onStart: (g) => {
            if (process.stdout.isTTY) process.stdout.write(`${ui.dim('…')} ${g.name} ${ui.dim(g.command)}\r`);
          },
          onFinish: (r) => {
            if (process.stdout.isTTY) process.stdout.write('\x1b[2K');
            const line = `${r.name} ${ui.dim(ui.secs(r.durationMs))}`;
            if (r.passed) ui.ok(line);
            else if (r.required) ui.fail(`${line} ${ui.red(r.failureReason ?? '')}`);
            else ui.warn(`${line} (optional)`);
            if (!r.passed && r.output) console.log(ui.dim(r.output.split('\n').slice(-15).map((l) => '    ' + l).join('\n')));
          },
          onReviewStart: (i) => ui.info(`AI review of ${i.files} file(s)${i.truncated ? ' (truncated to fit budget)' : ''}…`),
        },
  });

  const saved = await saveReport(config, report);
  if (report.preview) {
    const tokens = estimateTokens(report.preview.chars + rules.length) + 1_500;
    const cost = estimateCost(config.review.model, config.review.effort, tokens, config.review.pricing);
    if (quiet) {
      console.log(
        JSON.stringify({ ...report, dryRun: true, estimatedInputTokens: tokens, estimatedCostUsd: cost ? { low: cost.low, high: cost.high } : null }, null, 2),
      );
    } else printPreview(report, tokens, cost, config.review.model, saved.markdown);
  } else if (quiet) console.log(JSON.stringify(report, null, 2));
  else printSummary(report, saved.markdown);
  return report.passed ? 0 : 1;
}
