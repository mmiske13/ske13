# Change: Skills — knowledge the agent loads when a question needs it

## Why
The agent knows only a short Angular rules file, sent with every request. Questions about
testing, NgRx, routing or Playwright need much more guidance than fits in every request,
and developers want to add their own team conventions.

## What Changes
- A skill uses the Agent Skills format: a `<name>/SKILL.md` folder with optional reference
  files, or a single `<name>.md` file; frontmatter `name`, `description` and the ske13
  extension `requires`.
- Built-in skills ship as `.md` files: `ngrx` and `playwright-angular` in
  `@ske13/rules-angular/skills/`, `playwright-e2e` in a new package `@ske13/skills-playwright`.
  General Angular guidance comes from the Angular team's `angular-developer` skill
  (github.com/angular/skills), installed on request rather than bundled: it stays current,
  and the repository has no LICENSE file to redistribute under.
- `ske13 skills add <source>` installs folder skills from a git repository or folder
  (re-run to update); `ske13 skills remove <name>` removes one. `ske13 init` suggests the
  Angular team's skill for Angular projects.
- Personal skills in `~/.ske13/skills/`, project skills in `~/.ske13/projects/<id>/skills/`.
  A project skill overrides a personal one of the same name, which overrides a built-in.
  Nothing is written in the user's repository.
- `requires` turns a built-in skill on only when the project depends on the packages it
  names (from `package.json`).
- `ske13 ask` lists active skills (name + description) in the cached system prompt and gives
  the model a `load_skill` tool to read one in full.
- New `ske13 skills` command: list, show, new, add, remove, path.
- `ske13 init` detects Playwright and records it in the project context.

## Impact
- Specs: new `skills`; `ask` (load_skill).
- Code: `@ske13/core` (skill loader, paths), `@ske13/rules-angular` (skills, detection),
  new `@ske13/skills-playwright`, `@ske13/provider-claude` (tool), `ske13` CLI.
- Later: skills in `ske13 check` / `review`, a committed repo `.ske13/skills/` for team mode,
  `ske13 test` that writes tests (separate change).
