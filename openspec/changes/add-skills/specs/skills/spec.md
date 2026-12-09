## ADDED Requirements

### Requirement: Skill file
A skill SHALL be either a folder `<name>/SKILL.md` (the Agent Skills format) or a single
file `<name>.md`. Its frontmatter has `name` (lowercase letters, digits and dashes, matching
the folder or file name), `description` and optionally `requires` (a list of npm package
names; an entry `a|b` matches either); other keys such as `license` and `metadata` are
ignored. The body after the frontmatter is the guidance. A skill without a valid name or
description SHALL be skipped with a warning.

### Requirement: Reference files
Text files inside a skill folder other than `SKILL.md` (`.md`, `.txt`, `.json`, `.yaml`,
`.ts`, `.js`, `.html`, `.css`, `.scss`; at most 200 KB each; symbolic links excluded) are
the skill's reference files. `load_skill` with `file` SHALL return one of them and nothing
outside the folder. Reference files loaded for one question SHALL share a budget of
120,000 characters.

### Requirement: Installing skills
`ske13 skills add <source>` SHALL accept a GitHub URL (optionally `/tree/<ref>/<path>`),
another git URL or a local folder, fetch it (shallow clone for git), and copy every folder
containing a `SKILL.md` (up to three levels deep) into `~/.ske13/skills/`, or the project's
skills folder with `--project`. It SHALL:
- install only the named skills with `--only`;
- skip invalid skills with the reason;
- replace skills installed earlier from the same source (update), and keep a skill of the
  same name from elsewhere unless `--force`;
- record each skill's source and commit in `.sources.json` in that folder;
- copy files only, never run anything from a skill, and not follow symbolic links.

`ske13 skills remove <name>` SHALL delete a personal (or with `--project`, project) skill.

#### Scenario: Angular team skill
- **WHEN** the user runs `ske13 skills add https://github.com/angular/skills --only angular-developer`
- **THEN** `~/.ske13/skills/angular-developer/` holds its `SKILL.md` and reference files
- **AND** `ske13 skills` lists it as personal, with its reference-file count and source

### Requirement: Skill sources and precedence
ske13 SHALL load skills from, in increasing precedence: built-in skill folders of the
installed packs, `~/.ske13/skills/`, and `~/.ske13/projects/<id>/skills/` for the current
project. A skill SHALL replace any lower-precedence skill with the same name. ske13 SHALL NOT
read or write skills inside the user's repository.

#### Scenario: Personal override
- **WHEN** `~/.ske13/skills/playwright-e2e.md` exists
- **THEN** it is used instead of the built-in `playwright-e2e`

### Requirement: Activation
A skill with `requires` SHALL be active only when every entry matches a dependency or
devDependency in the project's `package.json`. A skill without `requires` SHALL always be
active. Outside a project with a `package.json`, only skills without `requires` are active.

#### Scenario: NgRx skill
- **WHEN** the project depends on `@ngrx/store`
- **THEN** the `ngrx` skill is active; otherwise it is listed as inactive with the reason

### Requirement: Skills in ask
`ske13 ask` SHALL list each active skill's name and description in the system prompt and
SHALL give the model a `load_skill` tool that returns a skill's full text. Loading a skill
SHALL print a progress line and SHALL NOT count against `--max-tool-calls`; a skill is
returned in full once per question.

### Requirement: skills command
- `ske13 skills` SHALL list all skills with source (built-in, personal, project), whether
  active (and why not), and description.
- `ske13 skills show <name>` SHALL print a skill's text.
- `ske13 skills new <name>` SHALL create a template in `~/.ske13/skills/`, or with
  `--project` in the current project's skills folder, and SHALL NOT overwrite an existing
  file.
- `ske13 skills path` SHALL print the personal and project skill folders.
