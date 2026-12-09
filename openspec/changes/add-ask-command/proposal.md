# Change: Ask the agent a question from the command line

## Why
Developers want advice before there is code to review, e.g. "I'm building an ecommerce
app, which architecture should I use?". Today every ske13 command is a review with a fixed
findings format, so free-form questions have no home.

## What Changes
- New `ske13 ask <question...>` command: a free-form answer streamed to the terminal as
  markdown.
- Uses the project's detected context and rules when run inside an initialized project;
  works anywhere else with default settings and no project context.
- Inside a git repository the model reads the code itself with read-only tools
  (`list_files`, `search`, `read_file`): git-listed files only, secret files excluded,
  capped by `--max-tool-calls` and the read budget. `--no-tools` turns this off.
- `--with <paths...>` attaches folders or files up front, selected like `ske13 review`.
- Dry run by default, like `check` and `review`: prints the estimated tokens and cost;
  `--dry-run=false` sends the question.
- `--json` prints the answer, model, usage and cost as JSON.
- Provider interface gains an optional `ask()`; `@ske13/provider-claude` implements it with
  streaming.

## Impact
- Specs: new `ask`; `provider-interface` (optional `ask`).
- Code: `@ske13/core` types, pricing and repository tools, `@ske13/provider-claude`, `ske13` CLI.
