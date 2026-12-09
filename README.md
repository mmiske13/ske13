# ske13

**AI agents with quality gates for Angular development.**

ske13 sits between you and the model. Instead of trusting AI output, it runs your project's
own checks (lint, tests, build) and an AI reviewer that checks your code against *your*
Angular rules. Personal mode leaves no trace in your repository.

> **Status: 0.1, in development.** Available: `auth`, `init`, `check`, `review`, `config`.
> Planned: `fix` (AI fixes and re-checks), `task` (plan → implement → verify), team/CI mode.
> Not published to npm yet.

## Contents

- [Requirements](#requirements)
- [Install](#install)
- [Authentication](#authentication)
- [Quick start](#quick-start)
- [Dry run by default](#dry-run-by-default)
- [Commands](#commands)
- [Skills](#skills)
- [Cost](#cost)
- [Configuration](#configuration)
- [Troubleshooting](#troubleshooting)
- [Development](#development)

## Requirements

- Node.js 20.12 or newer
- pnpm 9 (to build from source)
- git (every command that works on a project needs a git repository)
- A Claude Console account with API credits. A Claude.ai subscription login does not work here;
  usage is billed per token through the Console.

## Install

```bash
git clone git@github.com:mmiske13/ske13.git
cd ske13
pnpm install
pnpm build
cd packages/cli && npm link
```

`npm link` makes `ske13` a global command that runs your local build. With nvm, it is linked
for the Node version that was active when you ran it.

```bash
ske13 --version
```

To remove it:

```bash
npm unlink -g ske13
```

## Authentication

Either sign in with Anthropic's CLI (no key to manage; ske13 picks it up automatically):

```bash
ant auth login
```

Or store an API key from <https://platform.claude.com/settings/keys>:

```bash
ske13 auth
```

ske13 uses the first of: the `ANTHROPIC_API_KEY` environment variable, the key stored by
`ske13 auth`, then the Anthropic SDK's own sign-in.

If you also use Claude Code and it warns that its own login is expiring, run `/login` there
first, so it does not switch to your Console sign-in.

## Quick start

```bash
cd ~/path/to/your-angular-app
ske13 init
ske13 check                    # gates + preview of the review and its cost (no tokens spent)
ske13 check --dry-run=false    # gates + the actual AI review
```

If your base branch is `develop`:

```bash
ske13 check --base origin/develop
```

## Dry run by default

The commands that spend tokens, `check`, `review` and `ask`, **do not call the API unless you ask**.
By default they show what would be sent and the estimated cost:

```bash
ske13 check                              # preview
ske13 check --dry-run=false              # real review, spends tokens

ske13 review src/app/transactions                    # preview
ske13 review src/app/transactions --dry-run=false    # real review, spends tokens
```

- Write it with the `=`: `--dry-run=false`.
- Any value other than `true` or `false` is an error, so a typo never spends tokens.
- A dry run needs no API key.
- In a `check` dry run the lint, test and build gates **still run**, because they are free and
  run on your machine. Add `--no-gates` to skip them.

## Commands

| Command | What it does | Calls the API |
|---|---|---|
| `ske13 auth` | Store, show or remove your API key | no |
| `ske13 init` | Set up the current project | no |
| `ske13 check` | Run gates and review your **changes** | only with `--dry-run=false` |
| `ske13 review <paths...>` | Audit **existing code** in folders or files | only with `--dry-run=false` |
| `ske13 ask <question...>` | Ask a **question**; reads your code to answer it | only with `--dry-run=false` |
| `ske13 skills` | List, show and create skills for `ask` | no |
| `ske13 config` | Show this project's config | no |

`ske13 --help` or `ske13 <command> --help` shows the options.

### `ske13 auth`

```bash
ske13 auth              # prompt for a key (hidden) and save it
ske13 auth --status     # show which credential will be used
ske13 auth --logout     # remove the saved key
```

The key is saved to `~/.ske13/credentials.json`, readable only by you.

### `ske13 init`

```bash
ske13 init              # same as --personal
ske13 init --personal   # config, rules and reports live in ~/.ske13
ske13 init --force      # detect again and overwrite the config (rules are kept)
```

Detects the Angular version, package manager, test runner and main project, and creates the
lint, test and build gates. Nothing is written inside your repository.

`--team` (committed config and CI) is not available yet.

`--force` replaces the whole config, including any changes you made to it by hand.

### `ske13 check`

Reviews what you changed.

```bash
ske13 check                            # gates + preview (default)
ske13 check --dry-run=false            # gates + AI review
ske13 check --base origin/develop      # compare against another branch (-b)
ske13 check --base HEAD~3              # the last 3 commits plus your working tree
ske13 check --base HEAD                # only uncommitted changes
ske13 check --staged                   # only staged changes (-s)
ske13 check --no-gates                 # skip lint/test/build
ske13 check --no-review                # gates only, no preview
ske13 check --json                     # print the result as JSON
```

These options combine, for example
`ske13 check --base origin/develop --no-gates --dry-run=false`.

How it decides:

1. **Gates**: every gate in the config runs in order, with `CI=true`. A failed required gate
   fails the check. Gates always run on the project as it is on disk, also with `--staged`.
2. **Changes**: your working tree, including new files, compared with where your branch left
   the base. Without `--base` or a configured `base`, ske13 tries `origin/HEAD`,
   `origin/main`, then `origin/master`. If none exist it uses `HEAD`, which means **only
   uncommitted changes**. Lockfiles and build output are left out.
3. **AI review** (only with `--dry-run=false`): the diff, the changed files and your rules go to Claude. If nothing changed,
   the review is skipped and costs nothing. Large changes are trimmed to
   `review.maxDiffChars`, and the output says so.
4. **Verdict**: the check fails if a required gate failed, a finding is at or above
   `review.failOn` (default `major`), or the review could not run. A dry run is judged on the
   gates alone: passing it does **not** mean the code was reviewed.

### `ske13 review`

Audits code as it is now. No changes needed, and no gates run.

```bash
ske13 review src/app/transactions                    # preview: files, tokens, cost (default)
ske13 review src/app/transactions --dry-run=false    # AI review of that folder
ske13 review src/app/core src/app/shared/ui          # several folders
ske13 review src/app/transactions/list.component.ts  # a single file
ske13 review src/app/transactions --with-tests       # include *.spec.ts, *.test.ts, …
ske13 review src/app --max-chars 60000               # smaller budget, lower cost
ske13 review src/app/transactions --json             # print the result as JSON
```

Add `--dry-run=false` to any of these to run the real review.

What is sent:

- only files git lists (tracked, or new and not ignored), so ignored files never go out
- only `.ts`, `.html`, `.scss`, `.css`, `.sass`, `.less` and `.json` files under your paths
- no test files unless you pass `--with-tests`
- no files over 100 KB
- whole files only, up to the character budget; the rest are listed as skipped

Tracked files are sent as they are, so read the dry-run file list if a folder may contain secrets.

### `ske13 ask`

Ask a question and get an answer streamed to your terminal. Inside a git repository the
agent **reads the code itself** before answering: it lists folders, searches and opens the
files it needs, and cites them as `path:line`.

```bash
ske13 ask "How is authentication implemented in this project?"                 # preview: cost range
ske13 ask "How is authentication implemented in this project?" --dry-run=false # get the answer
ske13 ask "Which architecture fits an ecommerce app?" --no-tools --dry-run=false
ske13 ask "how should I split state here?" --with src/app/cart --dry-run=false # attach a folder up front
```

While it works you see what it looks at:

```
  › search HttpInterceptorFn|withInterceptors
  › read src/app/core/auth/auth.interceptor.ts
  › read src/app/app.config.ts
```

What the agent can see:

- only files git lists (tracked, or new and not ignored), inside the repository
- never `.env*`, `.npmrc`, `.netrc`, private keys, `*.pem`, `*.key`, `credentials*.json` or `secrets.*`
- it can only read: it never writes files or runs commands

Limits per question, so a question can't run away with your money:

- `--max-tool-calls <n>`: file lists, searches and reads (default 25)
- `review.maxDiffChars`: characters all tool results may return (default 120,000)
- past either limit the agent is told to answer with what it found

Options:

- `--no-tools` stops the agent reading the repository; it answers from the question, `--with`
  and skills. Use it for general questions; it is also cheaper.
- `--with <paths...>` attaches files up front, selected like `ske13 review` (same budget,
  `--with-tests`, `--max-chars`). Put the question **before** `--with`.
- Inside a project set up with `ske13 init`, the answer uses its model, effort, detected
  context and your rules. Outside a git repository it still answers, without reading code.
- The dry run shows a cost range: from a one-request answer to the whole read budget used.
- Each question starts fresh, with no memory of earlier ones.
- In a terminal the answer is formatted (headings, lists, code blocks, tables, wrapped to
  the window). Piped output, `--raw` and `NO_COLOR` give plain markdown or no colors.

### `ske13 config`

```bash
ske13 config           # print this project's config
ske13 config --path    # print only the file path
```

On macOS, open it in your editor with:

```bash
open "$(ske13 config --path)"
```

### Exit codes

| Code | Meaning |
|---|---|
| `0` | passed; for a dry run, the gates passed or none ran |
| `1` | failed: a gate, a blocking finding or a review error; also unknown options or missing arguments |
| `2` | ske13 could not run (for example, the project is not set up, or an invalid `--dry-run` value) |

## Skills

Skills are detailed guidance the agent loads **only when a question needs it**, such as
how to write Angular tests or Playwright e2e tests. Every request lists the skills' names
and descriptions (a few hundred tokens, cached); when one matches, the agent loads its full
text with a `load_skill` tool, shown as `› skill playwright-e2e`.

Built-in skills, turned on when your `package.json` has what they need:

| Skill | On when the project uses | Covers |
|---|---|---|
| `ngrx` | `@ngrx/store` or `@ngrx/signals` | Store, effects, selectors, Signal Store, testing them |
| `playwright-e2e` | `@playwright/test` | Locators, assertions, fixtures, auth with storageState, mocking, flakiness |
| `playwright-angular` | `@playwright/test` and `@angular/core` | `ng serve` as web server, Angular Material locators, OIDC login, what to e2e test |

For Angular itself, install the Angular team's own skill. It covers components, signals,
forms, DI, routing, SSR, accessibility and testing, in 44 reference files the agent reads
only as needed, and it is updated by the Angular team:

```bash
ske13 skills add https://github.com/angular/skills --only angular-developer
```

`ske13 init` suggests this for Angular projects. Run the same command again to update.

```bash
ske13 skills                           # list skills: source, on/off and why
ske13 skills show playwright-e2e       # read one
ske13 skills add <git url or folder>   # install skills (folders with SKILL.md); again to update
ske13 skills remove angular-developer  # remove an installed or personal skill
ske13 skills new wallet-conventions    # write your own, for every project
ske13 skills new auth-flow --project   # write your own, for this project only
ske13 skills path                      # where the folders are
```

`skills add` takes a GitHub URL (also `.../tree/<branch>/<folder>`), any git URL or a local
folder, and installs every folder with a `SKILL.md` it finds (`--only` to pick, `--project`
for one project, `--force` to replace a skill of the same name from elsewhere). Skills are
copied as files; nothing in them is ever run. **Skills are instructions the agent follows,
so add them only from sources you trust.**

Skills use the Agent Skills format: a `<name>/SKILL.md` folder (optionally with reference
files such as `references/*.md` that `SKILL.md` links to), or a single `<name>.md` file.
Both start with a short header:

```markdown
---
name: wallet-conventions
description: Our conventions for feature folders, services and NgRx in the wallet apps
requires: ["@ngrx/store"]     # optional: only on when the project depends on these
---

- Feature folders: `src/app/features/<name>/` with `data-access/`, `ui/`, `feature/`
- …
```

| Where | Used for |
|---|---|
| `~/.ske13/projects/<id>/skills/` | this project only (wins) |
| `~/.ske13/skills/` | all your projects |
| built into ske13 | defaults |

A skill with the same name as a lower one replaces it, so to change `playwright-e2e`, create
your own `playwright-e2e` with `ske13 skills new playwright-e2e` and edit it. Nothing is
written into your repository.

## Cost

- A dry run (the default) shows an **estimated cost range**: the input tokens plus a typical
  output range (thinking included) for the configured effort.
- A real run (`--dry-run=false`) prints the **actual cost**, from the API's token usage.
- Prices are list prices as of November 2026, not your bill. The Console shows what you are
  charged.

The default model is `claude-opus-5-5` at effort `high`. To spend less, set a cheaper model in
the config, for example `claude-sonnet-5-5`.

## Configuration

### Where things live

```
~/.ske13/
  credentials.json               your API key (mode 0600)
  rules/angular.md               your Angular rules, for all projects (edit these)
  projects/<name>-<hash>/
    config.json                  this project's settings
    rules.md                     extra rules for this project only
    reports/                     check-*.md/json and audit-*.md/json
```

### `config.json`

```json
{
  "version": 1,
  "name": "my-app",
  "root": "/path/to/my-app",
  "mode": "personal",
  "rulePack": "angular",
  "base": "origin/develop",
  "gates": [
    { "name": "lint", "command": "npm run lint", "timeoutMs": 300000 },
    { "name": "test", "command": "npx ng test --watch=false" },
    { "name": "build", "command": "npx ng build", "required": false }
  ],
  "review": {
    "enabled": true,
    "provider": "claude",
    "model": "claude-opus-5-5",
    "effort": "high",
    "failOn": "major",
    "maxDiffChars": 120000
  },
  "context": { "framework": "Angular ^18.0.0" }
}
```

| Setting | Meaning |
|---|---|
| `base` | Default branch to compare against (optional; add it yourself) |
| `gates[].required` | `false` reports a failure without failing the check (default `true`) |
| `gates[].timeoutMs` | Stop a gate after this long (default 10 minutes) |
| `review.model` | Claude model id |
| `review.effort` | `low`, `medium`, `high`, `xhigh` or `max` |
| `review.failOn` | `info`, `minor`, `major` or `blocker` |
| `review.maxDiffChars` | Size budget for what is sent to the model |
| `review.pricing` | USD per million tokens for models ske13 has no price for: `{ "model-id": { "input": 3, "output": 15 } }` |
| `context` | Facts about the project that are given to the reviewer |

### Environment variables

| Variable | Effect |
|---|---|
| `ANTHROPIC_API_KEY` | Use this key instead of the stored one |
| `SKE13_HOME` | Use another folder instead of `~/.ske13` |
| `SKE13_DEBUG` | Print a stack trace when ske13 itself fails |
| `NO_COLOR` | Plain output |

## Safety

- ske13 never commits, pushes, stages, switches branches or installs anything.
- Gates are your project's own commands and run on your machine; review them in the config.
- `check` and `review` send source code to the Anthropic API. Make sure you are allowed to
  do that for the project you run it on.

## Troubleshooting

| Message | What to do |
|---|---|
| `not inside a git repository` | Use a real clone. A ZIP download has no `.git`; `git init` there is enough for `review`, but not for comparing with a branch |
| `this project is not set up yet` | Run `ske13 init` in the project |
| `base ref "…" does not exist` | Check `git branch -r` and pass the right `--base` |
| `Could not resolve authentication method` | Run `ant auth login` or `ske13 auth` |
| `credit balance is too low` | Add credits in the Console under Billing |
| A `401` error | The key was revoked or the sign-in expired; sign in again |
| `Review skipped: dry run` / nothing was reviewed | That is the default. Add `--dry-run=false` |
| The review covers only uncommitted work | No base branch was found; pass `--base origin/develop` |

## Development

```bash
pnpm build     # compile all packages
pnpm dev       # recompile on every change (the linked ske13 picks it up)
pnpm test      # run the tests
```

| Package | What it does |
|---|---|
| `ske13` (`packages/cli`) | the command |
| `@ske13/core` | gates, git diff, file selection, config, review pipeline, pricing, reports |
| `@ske13/provider-claude` | review provider on the Claude API |
| `@ske13/rules-angular` | Angular detection, suggested gates, review rules |

Specs live in `openspec/`: project context in `openspec/project.md`, capabilities in
`openspec/specs/`, proposals in `openspec/changes/`.
