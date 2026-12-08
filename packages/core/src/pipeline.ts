import { collectDiff } from './git.js';
import { runGates, type GateEvents } from './gates.js';
import { severityRank, type CheckReport, type GateResult, type ProjectConfig, type ReviewProvider } from './types.js';

export interface CheckOptions {
  base?: string;
  staged?: boolean;
  runGates?: boolean;
  runReview?: boolean;
  /** Merged rules text (rule pack + personal + project). */
  rules: string;
  provider?: ReviewProvider;
  events?: GateEvents & {
    onReviewStart?(info: { files: number; chars: number; truncated: boolean }): void;
  };
}

function describeContext(config: ProjectConfig): string {
  const lines = Object.entries(config.context).map(([k, v]) => `- ${k}: ${v}`);
  return [`Project: ${config.name}`, ...lines].join('\n');
}

export async function runCheck(config: ProjectConfig, opts: CheckOptions): Promise<CheckReport> {
  const startedAt = new Date();
  const failReasons: string[] = [];

  const gates: GateResult[] = opts.runGates === false ? [] : await runGates(config.gates, config.root, opts.events);
  for (const g of gates) {
    if (g.required && !g.passed) failReasons.push(`gate "${g.name}" failed (${g.failureReason})`);
  }

  const bundle = await collectDiff(config.root, {
    base: opts.base,
    configuredBase: config.base,
    staged: opts.staged,
    maxChars: config.review.maxDiffChars,
  });

  let review: CheckReport['review'];
  if (opts.runReview === false || !config.review.enabled) {
    review = { status: 'skipped', reason: 'review disabled' };
  } else if (!bundle.diff.trim()) {
    review = { status: 'skipped', reason: `no changes against ${bundle.base}` };
  } else if (!opts.provider) {
    review = { status: 'skipped', reason: `no provider for "${config.review.provider}"` };
  } else {
    opts.events?.onReviewStart?.({
      files: bundle.files.length,
      chars: bundle.diff.length,
      truncated: bundle.truncated,
    });
    try {
      const result = await opts.provider.review(
        { diff: bundle.diff, files: bundle.files, rules: opts.rules, projectContext: describeContext(config) },
        { model: config.review.model, effort: config.review.effort },
      );
      review = { status: 'done', result, truncated: bundle.truncated };
      const threshold = severityRank(config.review.failOn);
      const blocking = result.findings.filter((f) => severityRank(f.severity) >= threshold);
      if (blocking.length) failReasons.push(`${blocking.length} review finding(s) at or above "${config.review.failOn}"`);
    } catch (err) {
      review = { status: 'error', error: err instanceof Error ? err.message : String(err) };
      failReasons.push('review failed to run');
    }
  }

  return {
    project: config.name,
    startedAt: startedAt.toISOString(),
    durationMs: Date.now() - startedAt.getTime(),
    base: bundle.base,
    gates,
    review,
    passed: failReasons.length === 0,
    failReasons,
  };
}
