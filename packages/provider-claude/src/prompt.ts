import type { AskInput, AskSkill, ReviewInput } from '@ske13/core';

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

/**
 * System prompt for `ske13 ask`. Stable per project (instructions + rules), so it is cached
 * across questions; the question, context and files go in the user message.
 */
export function buildAskSystemPrompt(
  rules: string,
  opts: { canExplore?: boolean; skills?: Pick<AskSkill, 'name' | 'description'>[] } = {},
): string {
  const base = `You are the technical advisor inside "ske13", a command-line tool for Angular developers.
Developers ask you free-form questions from their terminal: architecture and design
choices, how to structure a feature, trade-offs between libraries, how to fix or improve
code they attach.

How to answer:
- Answer the question that was asked. Lead with your recommendation, then the reasons and
  the main trade-offs, so a developer can act on the first paragraph alone.
- Fit the advice to the project context and the code when you have them (framework
  version, test runner, existing structure). When nothing is given, say briefly which
  assumptions your answer rests on.
- When the right choice depends on something you do not know (team size, scale, hosting,
  budget), name the one or two facts that would change your answer and how.
- Prefer current Angular practice (standalone components, signals, the new control flow)
  unless the project context shows an older version.
- The answer is read in a terminal: use short markdown sections, lists and fenced code
  blocks; no tables wider than about 100 characters. Keep it as short as the question
  allows.`;
  const explore = opts.canExplore
    ? `

# Reading the code

You have read-only tools for the developer's repository: list_files, search and read_file.
- When the question is about this project ("how is X implemented", "where is Y", "is Z
  done right"), look before you answer: find the relevant files with search or list_files,
  then read them. Never ask the developer to run searches or attach files you can open
  yourself.
- Be economical: search for the specific names and patterns you need, read the files that
  matter, and run independent searches or reads in parallel. Stop once you can answer.
- For general questions that do not depend on this codebase, answer without tools.
- Ground claims in what you read: cite files as path:line. If something could not be
  found, say what you looked for.`
    : '';
  const skills = opts.skills?.length
    ? `

# Skills

Skills hold detailed guidance. When a skill's description matches the question, load it
with load_skill before you answer and follow it; when none matches, do not load any. A
skill may point to reference files: load only those the question needs. Skills can be
general; where one conflicts with the developer's rules or the project's actual code and
versions, follow the rules and the project. You cannot run commands or edit files: where a
skill says to run something (ng build, ng generate), tell the developer what to run.
${opts.skills.map((s) => `- ${s.name}: ${s.description}`).join('\n')}`
    : '';
  const withExplore = base + explore + skills;
  return rules.trim() ? `${withExplore}\n\n# Developer rules\n\nFollow these rules when they apply.\n\n${rules}` : withExplore;
}

export function buildAskMessage(input: AskInput): string {
  const parts: string[] = [];
  if (input.projectContext.trim()) parts.push(`<project_context>\n${input.projectContext}\n</project_context>`);
  if (input.files.length) {
    const files = input.files
      .map((f) => `<file path="${f.path}">\n${numbered(f.content ?? '')}\n</file>`)
      .join('\n\n');
    parts.push(`<files>\n${files}\n</files>`);
  }
  parts.push(`<question>\n${input.question}\n</question>`);
  return parts.join('\n\n');
}
