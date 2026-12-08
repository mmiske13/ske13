import { collectFiles, estimateCost, estimateTokens, formatUsd, gitToplevel, loadProjectConfig, loadRules, runAudit, saveReport } from '@ske13/core';
import { angularRules, parseMajor } from '@ske13/rules-angular';
import { CliError, ui } from '../ui.js';
import { printSummary, providerFor } from './check.js';

export interface ReviewFlags {
  dryRun: boolean;
  withTests?: boolean;
  maxChars?: number;
  json?: boolean;
}

export async function reviewCommand(reviewPaths: string[], flags: ReviewFlags): Promise<number> {
  const root = await gitToplevel(process.cwd());
  if (!root) throw new CliError('not inside a git repository');
  const config = await loadProjectConfig(root);
  if (!config) throw new CliError('this project is not set up yet; run `ske13 init --personal` first');

  const maxChars = flags.maxChars ?? config.review.maxDiffChars;
  let selection;
  try {
    selection = await collectFiles(root, reviewPaths, { cwd: process.cwd(), maxChars, withTests: flags.withTests });
  } catch (err) {
    throw new CliError(err instanceof Error ? err.message : String(err));
  }
  const rules = await loadRules(config, angularRules(parseMajor(config.context.framework)));
  // Line numbers added in the prompt cost ~6 characters per line.
  const lines = selection.files.reduce((n, f) => n + (f.content?.split('\n').length ?? 0), 0);
  const estimate = estimateTokens(selection.totalChars + lines * 6 + rules.length) + 1_500;
  const quiet = Boolean(flags.json);
  const cost = estimateCost(config.review.model, config.review.effort, estimate, config.review.pricing);
  const costText = cost
    ? `≈ ${formatUsd(cost.low)}–${formatUsd(cost.high)}`
    : `cost unknown (no price for ${config.review.model}; add review.pricing in the config)`;

  if (!quiet) {
    console.log(ui.bold(`ske13 review · ${config.name}`), ui.dim(selection.scope.join(', ')));
    console.log(
      `  ${selection.files.length} file(s), ${selection.totalChars.toLocaleString()} chars, ~${estimate.toLocaleString()} input tokens` +
        ui.dim(` (budget ${maxChars.toLocaleString()} chars, model ${config.review.model})`),
    );
    console.log(
      `  estimated cost ${ui.bold(costText)}` +
        (cost ? ui.dim(` (input ~${estimate.toLocaleString()} tokens + ${cost.outputTokens[0].toLocaleString()}–${cost.outputTokens[1].toLocaleString()} output tokens incl. thinking, effort ${config.review.effort})`) : ''),
    );
    if (selection.excludedTests) console.log(ui.dim(`  ${selection.excludedTests} test file(s) left out (use --with-tests to include them)`));
    if (selection.skipped.length) {
      ui.warn(`${selection.skipped.length} file(s) skipped:`);
      for (const s of selection.skipped.slice(0, 15)) console.log(ui.dim(`    ${s.path}: ${s.reason}`));
      if (selection.skipped.length > 15) console.log(ui.dim(`    … and ${selection.skipped.length - 15} more (see the report)`));
      if (selection.skipped.some((s) => s.reason === 'over budget')) {
        console.log(ui.dim('  Tip: review a narrower folder, or raise --max-chars.'));
      }
    }
  }

  if (flags.dryRun) {
    if (quiet) {
      console.log(
        JSON.stringify(
          {
            ...selection,
            files: selection.files.map((f) => f.path),
            estimatedInputTokens: estimate,
            estimatedCostUsd: cost ? { low: cost.low, high: cost.high } : null,
          },
          null,
          2,
        ),
      );
    } else {
      for (const f of selection.files) console.log(`    ${f.path} ${ui.dim(`${f.content?.length ?? 0} chars`)}`);
      ui.info(`Dry run: nothing was sent to the API. Add ${ui.bold('--dry-run=false')} to run the AI review.`);
    }
    return 0;
  }

  if (!selection.files.length) {
    ui.warn('No reviewable files found in the given paths.');
    return 0;
  }

  const provider = await providerFor(config.review.provider);
  if (!provider) throw new CliError(`no provider for "${config.review.provider}"`);
  if (!quiet) ui.info('AI review…');

  const report = await runAudit(config, { selection, rules, provider });
  const saved = await saveReport(config, report);
  if (quiet) console.log(JSON.stringify(report, null, 2));
  else printSummary(report, saved.markdown);
  return report.passed ? 0 : 1;
}
