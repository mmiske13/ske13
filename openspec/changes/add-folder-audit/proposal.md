# Change: Add folder audit (`ske13 review <paths>`)

## Why
`ske13 check` only reviews changes. Developers also want to audit existing code (for
example one feature folder against their Angular rules) without making a change first,
and without sending the whole application to the model.

## What Changes
- New command `ske13 review <paths...>` that reviews the current content of the given
  folders or files, with no diff and no gates.
- Only files tracked by git or untracked-but-not-ignored are considered; source
  extensions only; test files excluded unless `--with-tests`.
- A character budget (`--max-chars`, default `review.maxDiffChars`) caps cost; files that
  do not fit are listed as skipped, never cut in half.
- A dry run (the default) lists the files, estimated tokens and cost without calling the API;
  `--dry-run=false` runs the review.
- `ReviewInput` gains `mode: 'diff' | 'audit'`; reports gain `kind` and `scope`.

## Impact
- Specs: new `folder-audit` capability.
- Code: `@ske13/core` (files collection, `runAudit`, report), `@ske13/provider-claude`
  (audit prompt), `ske13` CLI (`review` command).
