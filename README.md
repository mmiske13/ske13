# ske13

**AI agents with quality gates for Angular development.**

ske13 sits between you and the model. Instead of trusting AI output, it runs your project's
own checks (lint, tests, build) and then a separate AI reviewer that checks your changes
against *your* Angular rules. Personal mode leaves no trace in your repository.

> Status: 0.1 in development: `ske13 init`, `ske13 auth`, `ske13 check`. Next: `ske13 fix` (0.2), `ske13 task` (0.3).

## Use it (personal mode)

```bash
# once, from this repo
pnpm install && pnpm build
cd packages/cli && npm link        # `ske13` is now a global command

ske13 auth                            # stores your Anthropic API key in ~/.ske13/credentials.json

cd ~/WebstormProjects/your-angular-app
ske13 init --personal                 # detects Angular, lint, tests, build → ~/.ske13/projects/<id>/
ske13 check                           # gates + AI review of your changes vs origin/main
ske13 check --staged                  # only staged changes
ske13 check --base develop            # compare against another branch
ske13 check --no-review               # gates only, no API call
```

ske13 needs a Claude API key from the Claude Console (billed per token). A Claude.ai
subscription does not cover API usage.

## Where things live

```
~/.ske13/
  credentials.json                  your API key (mode 0600)
  rules/angular.md                  your personal Angular rules (edit these!)
  projects/<name>-<hash>/
    config.json                     gates, review model, failOn severity, diff budget
    rules.md                        extra rules for this project only
    reports/                        Markdown + JSON report of every run
```

Nothing is written inside your project. `ske13 check` only runs the project's existing
commands and reads git; it never commits, pushes, stages or installs anything.

## How `ske13 check` decides

1. **Gates**: every gate in `config.json` runs in order. A failed `required` gate fails the check.
2. **Diff**: working tree (including untracked files) vs the merge base with `origin/HEAD`
   (or `--base`), lockfiles and build output excluded, trimmed to `review.maxDiffChars`.
3. **AI review**: diff, changed files and rules go to Claude (`claude-opus-5-5`, effort `high`
   by default). Findings at or above `review.failOn` (default `major`) fail the check.
4. **Report**: summary in the terminal, full report in `~/.ske13/projects/<id>/reports/`.

Exit codes: `0` passed, `1` failed, `2` ske13 error.

## Packages

| Package | What it does |
|---|---|
| `@ske13/core` | gates runner, git diff, config, review pipeline, reports (no framework, no provider) |
| `@ske13/provider-claude` | review provider on the Claude API (structured outputs, prompt caching, refusal fallback) |
| `@ske13/rules-angular` | Angular detection, suggested gates, review rules |
| `@ske13/cli` | the `ske13` command |

## Develop

```bash
pnpm build      # tsc -b
pnpm test       # vitest
pnpm dev        # tsc -b --watch (the linked `ske13` picks up changes)
```

Specs live in `openspec/` (project context in `openspec/project.md`, capabilities in
`openspec/specs/`). Changes to the CLI or config shape start as a proposal in `openspec/changes/`.
