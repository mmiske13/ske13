# Personal Mode

## Purpose
Let one developer use ske13 on a work repository without leaving any trace in it.

## Requirements

### Requirement: Out-of-repo storage
ske13 SHALL store all configuration, rules, credentials and reports under the ske13 home
directory (`~/.ske13`, or `$SKE13_HOME` when set) and SHALL NOT create or modify files inside
the user's project when running in personal mode.

#### Scenario: Init in personal mode
- **WHEN** the user runs `ske13 init --personal` inside a git repository
- **THEN** ske13 writes `<ske13-home>/projects/<project-id>/config.json` and `rules.md`
- **AND** `git status` in the project shows no new or modified files

#### Scenario: Project identity
- **WHEN** two repositories share the same folder name
- **THEN** each gets a distinct project id derived from its folder name plus a hash of its absolute path

### Requirement: Credentials
ske13 SHALL resolve the Anthropic credential in this order: `ANTHROPIC_API_KEY` environment
variable, then `<ske13-home>/credentials.json`, then the Anthropic SDK's own resolution
(for example an `ant auth login` profile). The credentials file SHALL be written with mode 0600.

#### Scenario: Saving a key
- **WHEN** the user runs `ske13 auth` and enters a key
- **THEN** the key is stored in `<ske13-home>/credentials.json` with mode 0600 and is never printed back

### Requirement: No repository mutations
`ske13 check` SHALL be read-only with respect to the project: it may run the project's own
gate commands but SHALL NOT commit, push, switch branches, stage files or install dependencies.
