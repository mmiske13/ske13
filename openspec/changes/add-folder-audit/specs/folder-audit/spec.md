## ADDED Requirements

### Requirement: Audit selected paths
`ske13 review <paths...>` SHALL review the current content of the given folders or files
inside the repository, without requiring any change, and SHALL NOT run gates.

#### Scenario: Audit one feature folder
- **WHEN** the user runs `ske13 review src/app/transactions --dry-run=false`
- **THEN** only source files under that folder are sent for review
- **AND** findings, summary and token usage are printed and saved as an `audit` report

#### Scenario: Path outside the repository
- **WHEN** a path is outside the repository or does not exist
- **THEN** ske13 stops with an error before calling the model

### Requirement: File selection
ske13 SHALL select files listed by git (tracked, or untracked and not ignored) with source
extensions (`.ts`, `.html`, `.scss`, `.css`, `.sass`, `.less`, `.json`), SHALL exclude test
files (`*.spec.ts`, `*.test.ts`, `*.cy.ts`, `*.e2e.ts`) unless `--with-tests` is given, and
SHALL skip binary files and files over 100 KB.

### Requirement: Cost control
ske13 SHALL stop adding files once `--max-chars` (default `review.maxDiffChars`) would be
exceeded and SHALL list the skipped files. It SHALL be a dry run by default, printing the
selected files, estimated tokens and cost without calling the model; `--dry-run=false`
runs the review.

#### Scenario: Dry run
- **WHEN** the user runs `ske13 review src/app`
- **THEN** ske13 prints the files it would send, the skipped files and the estimated tokens
- **AND** makes no API call

### Requirement: Audit verdict
An audit SHALL fail (exit code 1) when a finding is at or above `review.failOn`, the same
rule as `ske13 check`.
