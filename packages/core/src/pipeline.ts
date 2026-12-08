import type { FileSelection } from './files.js';
import { collectDiff } from './git.js';
import { actualCost } from './pricing.js';
import { runGates, type GateEvents } from './gates.js';
import { severityRank, type CheckReport, type GateResult, type ProjectConfig, type ReviewProvider } from './types.js';

export interface CheckOptions {
  base?: string;
  staged?: boolean;
  runGates?: boolean;
  runReview?: boolean;
  /** Run gates and collect the changes, but do not call the model. */
  dryRun?: boolean;
  /** Merged rules text (rule pack + personal + project). */
  rules: string;
  provider?: ReviewProvider;
  events?: GateEvents & {
    onReviewStart?(info: { files: number; chars: number; truncated: boolean }): void;
  };
}

export function describeContext(config: ProjectConfig): string {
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
  let preview: CheckReport['preview'];
  if (opts.runReview === false || !config.review.enabled) {
    review = { status: 'skipped', reason: 'review disabled' };
  } else if (!bundle.diff.trim()) {
    review = { status: 'skipped', reason: `no changes against ${bundle.base}` };
  } else if (opts.dryRun) {
    review = { status: 'skipped', reason: 'dry run' };
    preview = {
      files: bundle.files.map((f) => f.path),
      chars: bundle.diff.length + bundle.files.reduce((n, f) => n + (f.content?.length ?? 0), 0),
      truncated: bundle.truncated,
    };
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
        { mode: 'diff', diff: bundle.diff, files: bundle.files, rules: opts.rules, projectContext: describeContext(config) },
        { model: config.review.model, effort: config.review.effort },
      );
      result.costUsd = actualCost(result.model, result.usage, config.review.pricing);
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
    kind: 'check',
    project: config.name,
    startedAt: startedAt.toISOString(),
    durationMs: Date.now() - startedAt.getTime(),
    base: bundle.base,
    gates,
    ...(preview ? { preview } : {}),
    review,
    passed: failReasons.length === 0,
    failReasons,
  };
}

export interface AuditOptions {
  selection: FileSelection;
  rules: string;
  provider: ReviewProvider;
}

/** Reviews the current content of selected files (no diff, no gates). */
export async function runAudit(config: ProjectConfig, opts: AuditOptions): Promise<CheckReport> {
  const startedAt = new Date();
  const failReasons: string[] = [];
  const { selection } = opts;
  let review: CheckReport['review'];

  if (!selection.files.length) {
    review = { status: 'skipped', reason: 'no reviewable files in the given paths' };
  } else {
    try {
      const result = await opts.provider.review(
        { mode: 'audit', diff: '', files: selection.files, rules: opts.rules, projectContext: describeContext(config) },
        { model: config.review.model, effort: config.review.effort },
      );
      result.costUsd = actualCost(result.model, result.usage, config.review.pricing);
      review = { status: 'done', result, truncated: selection.skipped.some((s) => s.reason === 'over budget') };
      const threshold = severityRank(config.review.failOn);
      const blocking = result.findings.filter((f) => severityRank(f.severity) >= threshold);
      if (blocking.length) failReasons.push(`${blocking.length} review finding(s) at or above "${config.review.failOn}"`);
    } catch (err) {
      review = { status: 'error', error: err instanceof Error ? err.message : String(err) };
      failReasons.push('review failed to run');
    }
  }

  return {
    kind: 'audit',
    project: config.name,
    startedAt: startedAt.toISOString(),
    durationMs: Date.now() - startedAt.getTime(),
    base: 'audit',
    scope: selection.scope,
    skipped: selection.skipped,
    gates: [],
    review,
    passed: failReasons.length === 0,
    failReasons,
  };
}
