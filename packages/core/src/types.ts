export const SEVERITIES = ['info', 'minor', 'major', 'blocker'] as const;
export type Severity = (typeof SEVERITIES)[number];

export function severityRank(severity: Severity): number {
  return SEVERITIES.indexOf(severity);
}

/** A deterministic check run in the project root, e.g. `npx ng lint`. */
export interface GateConfig {
  name: string;
  command: string;
  /** A failed required gate fails the whole check. Default: true. */
  required?: boolean;
  /** Default: 10 minutes. */
  timeoutMs?: number;
}

export interface GateResult {
  name: string;
  command: string;
  required: boolean;
  passed: boolean;
  exitCode: number | null;
  durationMs: number;
  /** Tail of combined stdout/stderr. */
  output: string;
  failureReason?: 'exit-code' | 'timeout' | 'spawn-error';
}

export interface ReviewSettings {
  enabled: boolean;
  /** Provider id, e.g. "claude". */
  provider: string;
  model: string;
  effort: 'low' | 'medium' | 'high' | 'xhigh' | 'max';
  /** Findings at or above this severity fail the check. */
  failOn: Severity;
  /** Character budget for diff + file contents sent to the model. */
  maxDiffChars: number;
}

export interface ProjectConfig {
  version: 1;
  /** Human-readable project name (folder name). */
  name: string;
  /** Absolute path of the project root. */
  root: string;
  mode: 'personal';
  /** Rule pack id, e.g. "angular". */
  rulePack: string;
  /** Default base ref for diffs; auto-detected when omitted. */
  base?: string;
  gates: GateConfig[];
  review: ReviewSettings;
  /** Free-form facts about the project detected at init (framework version, test runner...). */
  context: Record<string, string>;
}

export interface Finding {
  severity: Severity;
  /** Short rule id, e.g. "angular/signals-state" or "security/xss". */
  rule: string;
  file: string;
  line?: number;
  message: string;
  suggestion?: string;
}

export interface ChangedFile {
  path: string;
  status: 'added' | 'modified' | 'deleted' | 'renamed' | 'untracked';
  /** Current content, when it is text and within budget. */
  content?: string;
}

export interface DiffBundle {
  base: string;
  diff: string;
  files: ChangedFile[];
  truncated: boolean;
}

export interface ReviewInput {
  diff: string;
  files: ChangedFile[];
  rules: string;
  projectContext: string;
}

export interface ReviewOptions {
  model: string;
  effort: ReviewSettings['effort'];
  signal?: AbortSignal;
}

export interface ReviewResult {
  summary: string;
  findings: Finding[];
  model: string;
  usage: { inputTokens: number; outputTokens: number; cacheReadInputTokens?: number };
}

/** Model access for reviews. Implemented by provider packages (e.g. @ske13/provider-claude). */
export interface ReviewProvider {
  id: string;
  review(input: ReviewInput, options: ReviewOptions): Promise<ReviewResult>;
}

export interface CheckReport {
  project: string;
  startedAt: string;
  durationMs: number;
  base: string;
  gates: GateResult[];
  review:
    | { status: 'done'; result: ReviewResult; truncated: boolean }
    | { status: 'skipped'; reason: string }
    | { status: 'error'; error: string };
  passed: boolean;
  failReasons: string[];
}
