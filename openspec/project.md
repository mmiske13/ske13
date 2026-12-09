# Project Context

## Purpose
`ske13` is a command-line tool, published on npm, that orchestrates AI coding agents for
Angular projects and **controls the quality** of their work. It does not accept AI output on
trust: deterministic quality gates (lint, tests, build) decide, and a separate AI reviewer
checks changes against the developer's own rules.

## Scope
- In scope: CLI (`ske13`), quality gates runner, AI review of diffs, fix loop (0.2), task
  pipeline plan → implement → gates → review (0.3), Angular rule pack, run reports.
- Out of scope: runtime AI libraries for apps, hosting, committing/pushing on the user's
  behalf, styled UI.
- Later: React rule pack, more model providers, team/CI mode, APM package.

## Tech Stack
- TypeScript (ESM, NodeNext), Node >= 20.12, pnpm workspaces, `tsc -b` project references
- `@anthropic-ai/sdk` for Claude (structured outputs via Zod)
- `commander` for the CLI, `vitest` for tests

## Packages
| Package | Role |
|---|---|
| `@ske13/core` | Types, config + paths, gates runner, git diff, review pipeline, reports. No framework, no provider. |
| `@ske13/provider-claude` | `ReviewProvider` implementation on the Claude API. |
| `@ske13/rules-angular` | Angular project detection, suggested gates, Angular review rules, Angular skills. |
| `@ske13/skills-playwright` | Framework-neutral Playwright skills (markdown). |
| `@ske13/cli` | The `ske13` binary. |

## Conventions
- Core never imports a provider or a framework rule pack; they plug in through interfaces.
- Deterministic gates are authoritative; AI review is advisory unless a finding meets
  `failOn` severity.
- ske13 never commits, pushes, switches branches or installs dependencies in a user project.
- Personal mode is the default: nothing is written inside the user's repository.
- Every change to the public CLI or config shape starts as an OpenSpec change proposal.
