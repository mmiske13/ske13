# Change: Dry run by default for commands that spend tokens

## Why
A review costs money. The user should see the files and estimated cost first and opt in to
the paid call.

## What Changes
- **BREAKING**: `ske13 check` and `ske13 review` are dry runs unless `--dry-run=false`.
- `check` gains a review preview (files, estimated tokens and cost); gates still run.

## Impact
- Specs: `check-pipeline`, `folder-audit`.
- Code: `ske13` CLI, `runCheck` in `@ske13/core`.
