import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { paths } from './paths.js';
import { formatUsd } from './pricing.js';
import { severityRank, type CheckReport, type ProjectConfig } from './types.js';

const fence = (s: string) => '```\n' + s.replace(/```/g, "'''") + '\n```';
const secs = (ms: number) => `${(ms / 1000).toFixed(1)}s`;

export function reportToMarkdown(r: CheckReport): string {
  const audit = r.kind === 'audit';
  const out: string[] = [
    `# ske13 ${audit ? 'review (audit)' : 'check'}: ${r.project}`,
    '',
    `- Result: **${r.passed ? 'PASSED' : 'FAILED'}**`,
    `- Started: ${r.startedAt} (took ${secs(r.durationMs)})`,
    audit ? `- Scope: ${(r.scope ?? []).map((s) => `\`${s}\``).join(', ')}` : `- Base: \`${r.base}\``,
  ];
  if (r.failReasons.length) out.push(`- Why: ${r.failReasons.join('; ')}`);
  if (r.skipped?.length) {
    out.push('', `## Skipped files (${r.skipped.length})`, '', ...r.skipped.map((s) => `- ${s.path}: ${s.reason}`));
  }

  if (!audit) out.push('', '## Gates', '');
  if (!audit && !r.gates.length) out.push('_Gates skipped._');
  for (const g of r.gates) {
    out.push(`### ${g.passed ? '✅' : g.required ? '❌' : '⚠️'} ${g.name} (${secs(g.durationMs)})`, '', `\`${g.command}\``);
    if (!g.passed) out.push('', `Failed: ${g.failureReason}, exit code ${g.exitCode}`, '', fence(g.output || '(no output)'));
    out.push('');
  }

  out.push('## AI review', '');
  if (r.review.status === 'skipped') out.push(`_Skipped: ${r.review.reason}._`);
  else if (r.review.status === 'error') out.push(`**Error:** ${r.review.error}`);
  else {
    const { result, truncated } = r.review;
    out.push(
      result.summary,
      '',
      `Model: \`${result.model}\` · tokens in ${result.usage.inputTokens} / out ${result.usage.outputTokens}` +
        (result.usage.cacheReadInputTokens ? ` · cache read ${result.usage.cacheReadInputTokens}` : '') +
        (result.costUsd !== undefined ? ` · cost ≈ ${formatUsd(result.costUsd)}` : '') +
        (truncated ? ' · ⚠️ input truncated to fit budget' : ''),
      '',
    );
    const sorted = [...result.findings].sort((a, b) => severityRank(b.severity) - severityRank(a.severity));
    if (!sorted.length) out.push('No findings.');
    for (const f of sorted) {
      out.push(`- **${f.severity}** \`${f.rule}\` ${f.file}${f.line ? `:${f.line}` : ''}: ${f.message}`);
      if (f.suggestion) out.push(`  - Suggestion: ${f.suggestion}`);
    }
  }
  return out.join('\n') + '\n';
}

/** Writes <ske13-home>/projects/<id>/reports/<timestamp>.{md,json}. */
export async function saveReport(config: ProjectConfig, report: CheckReport): Promise<{ markdown: string; json: string }> {
  const dir = paths.reportsDir(config.root);
  await mkdir(dir, { recursive: true });
  const stamp = report.startedAt.replace(/[:.]/g, '-');
  const prefix = report.kind === 'audit' ? 'audit' : 'check';
  const markdown = path.join(dir, `${prefix}-${stamp}.md`);
  const json = path.join(dir, `${prefix}-${stamp}.json`);
  await writeFile(markdown, reportToMarkdown(report), 'utf8');
  await writeFile(json, JSON.stringify(report, null, 2) + '\n', 'utf8');
  return { markdown, json };
}
