import type { RepoTools } from './repo-tools.js';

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
  /** Optional USD-per-million-token prices for models ske13 does not know, or to override list prices. */
  pricing?: Record<string, { input: number; output: number }>;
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
  status: 'added' | 'modified' | 'deleted' | 'renamed' | 'untracked' | 'existing';
  /** Current content, when it is text and within budget. */
  content?: string;
}

export interface SkippedFile {
  path: string;
  reason: string;
}

export interface DiffBundle {
  base: string;
  diff: string;
  files: ChangedFile[];
  truncated: boolean;
}

export interface ReviewInput {
  /** diff: review the changes in `diff`. audit: review the current content of `files` (diff is empty). */
  mode: 'diff' | 'audit';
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
  usage: {
    inputTokens: number;
    outputTokens: number;
    cacheReadInputTokens?: number;
    cacheCreationInputTokens?: number;
  };
  /** USD cost at list prices, when the model's price is known. */
  costUsd?: number;
}

/** A free-form question for `ske13 ask`. */
export interface AskInput {
  question: string;
  /** Attached files (current content), possibly empty. */
  files: ChangedFile[];
  /** Merged rules text; empty outside an initialized project. */
  rules: string;
  /** Detected project facts; empty outside an initialized project. */
  projectContext: string;
  /** Read-only repository access; when given, the provider lets the model explore the code. */
  repo?: RepoTools;
  /** Active skills: listed by name and description, loaded in full on demand. */
  skills?: AskSkill[];
}

/** A skill as the provider sees it. */
export interface AskSkill {
  name: string;
  description: string;
  body: string;
  /** Reference files the skill links to (relative paths); empty for single-file skills. */
  files: string[];
  /** Reads one of `files`. */
  readFile(rel: string): Promise<string>;
}

export interface AskToolCall {
  tool: 'list_files' | 'search' | 'read_file' | 'load_skill';
  /** Short human-readable argument, e.g. the path or the pattern. */
  target: string;
}

export interface AskOptions extends ReviewOptions {
  /** Receives answer text as it is generated. */
  onText?(text: string): void;
  /** Called before each repository tool runs. */
  onToolCall?(call: AskToolCall): void;
  /** Most repository tool calls before the model is told to answer. */
  maxToolCalls?: number;
}

export interface AskResult {
  answer: string;
  model: string;
  usage: ReviewResult['usage'];
  /** The answer stopped at the output limit, or the run ended without one. */
  truncated: boolean;
  /** Tool calls made while answering (repository reads and skills loaded). */
  toolCalls: AskToolCall[];
  /** API requests made (one per model turn). */
  turns: number;
  /** USD cost at list prices, when the model's price is known. */
  costUsd?: number;
}

/** Model access for reviews. Implemented by provider packages (e.g. @ske13/provider-claude). */
export interface ReviewProvider {
  id: string;
  review(input: ReviewInput, options: ReviewOptions): Promise<ReviewResult>;
  /** Free-form questions (`ske13 ask`). Optional: providers may support reviews only. */
  ask?(input: AskInput, options: AskOptions): Promise<AskResult>;
}

export interface CheckReport {
  kind: 'check' | 'audit';
  project: string;
  startedAt: string;
  durationMs: number;
  /** check: the base ref. audit: "audit". */
  base: string;
  /** audit: the repo-relative paths that were audited. */
  scope?: string[];
  /** audit: files left out, with the reason. */
  skipped?: SkippedFile[];
  gates: GateResult[];
  /** Dry run: what the review would have sent. */
  preview?: { files: string[]; chars: number; truncated: boolean };
  review:
    | { status: 'done'; result: ReviewResult; truncated: boolean }
    | { status: 'skipped'; reason: string }
    | { status: 'error'; error: string };
  passed: boolean;
  failReasons: string[];
}
