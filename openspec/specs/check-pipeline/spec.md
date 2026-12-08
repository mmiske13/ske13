# Check Pipeline

## Purpose
`ske13 check` verifies the current changes with deterministic gates and an AI review and
returns a clear pass/fail result.

## Requirements

### Requirement: Gates run first and are authoritative
ske13 SHALL run every configured gate command in the project root, in configured order,
capturing exit code, duration and the tail of the output. A failed gate marked `required`
SHALL make the check fail regardless of the AI review.

#### Scenario: Lint fails
- **WHEN** the `lint` gate exits with a non-zero code
- **THEN** the report marks `lint` as failed with its output tail
- **AND** `ske13 check` exits with code 1

#### Scenario: Gate timeout
- **WHEN** a gate runs longer than its `timeoutMs`
- **THEN** ske13 stops it and records it as failed with reason `timeout`

### Requirement: Diff selection
ske13 SHALL review the changes between the merge base of a base ref and the working tree,
including untracked files. The base ref SHALL come from `--base`, else the project config,
else `origin/HEAD`, `origin/main`, `origin/master`, else `HEAD`. `--staged` SHALL limit the
review to staged changes.

#### Scenario: Nothing changed
- **WHEN** the selected diff is empty
- **THEN** ske13 skips the AI review and says so in the report

### Requirement: AI review
ske13 SHALL send the diff, the content of changed files (within the size budget), the merged
rules (rule pack + personal rules + project rules) and project context to the configured
`ReviewProvider`, and SHALL receive structured findings with severity, rule, file, optional
line, message and optional suggestion.

#### Scenario: Blocking finding
- **WHEN** a finding's severity is at or above the configured `failOn` severity
- **THEN** `ske13 check` exits with code 1

#### Scenario: Diff over budget
- **WHEN** the diff exceeds `maxDiffChars`
- **THEN** ske13 truncates file contents first, then the diff, and records the truncation in the report

### Requirement: Dry run by default
Commands that spend tokens SHALL NOT call the model unless the user passes `--dry-run=false`.
A dry run SHALL show the files and an estimated cost, SHALL need no credential, and `check`
SHALL still run its gates. Any `--dry-run` value other than `true` or `false` SHALL be an error.

#### Scenario: Plain check
- **WHEN** the user runs `ske13 check`
- **THEN** gates run, the review preview is printed and no API call is made

#### Scenario: Real review
- **WHEN** the user runs `ske13 check --dry-run=false`
- **THEN** the changes are sent to the provider and findings are reported

### Requirement: Reports
ske13 SHALL write a Markdown and a JSON report of every check run to
`<ske13-home>/projects/<project-id>/reports/` and print a summary to the terminal, including
token usage.
