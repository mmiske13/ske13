import type { ReviewInput } from '@ske13/core';

/**
 * Stable per project (instructions + rules), so it is cached across runs.
 * Volatile content (diff, files) goes in the user message.
 */
export function buildSystemPrompt(rules: string): string {
  return `You are the code reviewer inside "ske13", a quality-control tool for Angular developers.
You work in one of two modes, stated in each request:
- diff mode: you review a set of changes before the developer commits them.
- audit mode: you review the current content of selected files in an existing codebase.
Deterministic checks (lint, tests, build) run separately, so do not repeat what a linter
or compiler would report; focus on what they cannot see: correctness, design, framework
best practices, security, performance, accessibility and test quality.

How to review:
- In diff mode, review only the changed code (the diff) and use full file contents only
  as context. In audit mode, review the files as they are.
- Every finding must point to a concrete problem, with the file path and the line number
  (in the current version of the file) when you can tell it.
- Prefer a few precise, high-signal findings over many speculative ones. If the code is
  good, return no findings. In audit mode, report the most important problems first and
  group repeated occurrences of the same problem into one finding that names the files.
- Apply the developer's rules below. When a finding comes from one of those rules, use
  a rule id that names it (for example "angular/signals-state"); otherwise use a
  category id such as "correctness/…", "security/…", "performance/…", "a11y/…", "tests/…".
- Severity:
  - blocker: will break production, lose data, or open a security hole.
  - major: a real bug, or a clear violation of the developer's rules.
  - minor: maintainability or style issue worth fixing but not urgent.
  - info: optional suggestion.
- "suggestion" holds a short concrete fix (code is fine) or null.
- "summary" is two or three sentences on the overall quality of the code you reviewed.

# Developer rules

${rules}`;
}

function numbered(content: string): string {
  return content
    .split('\n')
    .map((line, i) => `${String(i + 1).padStart(4)}| ${line}`)
    .join('\n');
}

function buildAuditMessage(input: ReviewInput): string {
  const files = input.files
    .map((f) => `<file path="${f.path}">\n${numbered(f.content ?? '')}\n</file>`)
    .join('\n\n');
  return `Mode: audit

<project_context>
${input.projectContext}
</project_context>

<files>
${files}
</files>

Audit the files above (line numbers are shown before each line) and return your findings.`;
}

export function buildUserMessage(input: ReviewInput): string {
  if (input.mode === 'audit') return buildAuditMessage(input);
  const files = input.files
    .filter((f) => f.content !== undefined)
    .map((f) => `<file path="${f.path}" status="${f.status}">\n${f.content}\n</file>`)
    .join('\n\n');
  const fileList = input.files.map((f) => `- ${f.path} (${f.status})`).join('\n');
  return `Mode: diff

<project_context>
${input.projectContext}
</project_context>

<changed_files>
${fileList}
</changed_files>

<file_contents>
${files || '(not included: over the size budget)'}
</file_contents>

<diff>
${input.diff}
</diff>

Review the diff above and return your findings.`;
}
