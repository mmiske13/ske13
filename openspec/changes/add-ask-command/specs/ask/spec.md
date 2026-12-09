## ADDED Requirements

### Requirement: Ask a question
`ske13 ask <question...>` SHALL send a free-form question to the configured provider and
stream the answer to the terminal as it is generated. All words after `ask` form the
question.

#### Scenario: Architecture question
- **WHEN** the user runs `ske13 ask "I'm building an ecommerce app, which architecture should I use?" --dry-run=false`
- **THEN** the answer is printed as it streams
- **AND** the model, token usage (input including cache writes and reads), tool calls and
  cost are printed after it

### Requirement: Project awareness
Inside a repository initialized with `ske13 init`, ske13 SHALL use that project's model,
effort, detected context and rules. Elsewhere it SHALL use the default review settings and
send no project context, and SHALL NOT require `ske13 init`.

#### Scenario: Outside a project
- **WHEN** the user runs `ske13 ask "…" --dry-run=false` in a folder that is not a git repository
- **THEN** ske13 answers using the default model and no project context

### Requirement: Read the repository
Inside a git repository, unless `--no-tools` is given, ske13 SHALL let the model read the
code before answering through three read-only tools: `list_files` (folders with file
counts and files in a folder), `search` (extended-regex search over file contents) and
`read_file` (numbered lines of a file, in ranges). The tools SHALL:
- see only files git lists (tracked, or untracked and not ignored) inside the repository;
- never return files that commonly hold secrets (`.env*`, `.npmrc`, `.netrc`, private keys,
  `*.pem`, `*.key`, `credentials*.json`, `secrets.*`);
- never write, run or change anything.

Each tool call SHALL be printed as a progress line before the answer.

#### Scenario: Question about the project
- **WHEN** the user runs `ske13 ask "How is authentication implemented in this project?" --dry-run=false` in a repository
- **THEN** the model searches for and reads the relevant files itself
- **AND** the answer cites the files it read as `path:line`

#### Scenario: Secret file
- **WHEN** the model asks to read `.env`
- **THEN** the tool returns an error and no content

### Requirement: Exploration limits
ske13 SHALL limit one question to `--max-tool-calls` tool calls (default 25) and to
`review.maxDiffChars` characters of tool results. Past either limit the tools SHALL tell
the model to answer with what it has. The number of model turns SHALL be capped a few turns
past the tool-call limit; a run that ends without an answer SHALL be reported as such.

### Requirement: Attach code
`--with <paths...>` SHALL attach the current content of the given folders or files, selected
and budgeted like `ske13 review` (`--with-tests`, `--max-chars`). It SHALL fail before
calling the model when used outside a git repository or with a path outside it.

### Requirement: Cost control
`ske13 ask` SHALL be a dry run by default: it prints the attached files, estimated input
tokens and an estimated cost range and makes no API call. With repository reading on, the
range runs from a one-turn answer to the full read budget spent across the turn limit. `--dry-run=false` sends the question.

#### Scenario: Dry run
- **WHEN** the user runs `ske13 ask "which state library?"`
- **THEN** ske13 prints the estimate and how to send the question
- **AND** makes no API call and needs no credentials

### Requirement: Terminal formatting
When stdout is an interactive terminal, ske13 SHALL render the streamed markdown answer
(headings, lists, quotes, code blocks, tables, inline styles), wrapped to the terminal width
(at most 100 columns), and SHALL show an activity indicator until the first tool call or
answer text. When output is piped or `--raw` is given it SHALL print the markdown as
received; `NO_COLOR` SHALL turn colors off.

### Requirement: JSON output
With `--json`, ske13 SHALL print only a JSON object: in a dry run the estimate, otherwise the
answer, model, usage and cost.

### Requirement: Provider support
A provider without `ask` SHALL make `ske13 ask` fail with an error naming the provider.
