## ADDED Requirements

### Requirement: Optional ask
A provider MAY implement `ask(input: AskInput, options: AskOptions): Promise<AskResult>`.
`AskOptions` SHALL accept an `onText` callback that receives answer text as it is generated.
`AskInput` MAY carry `repo: RepoTools` (read-only repository access from `@ske13/core`);
a provider given one SHOULD expose it to the model as tools and call `onToolCall` before
each call. `AskOptions.maxToolCalls` limits the calls.
`AskResult` SHALL contain `answer`, `model`, `usage { inputTokens, outputTokens }`,
`toolCalls`, `turns` and `truncated`.

#### Scenario: Claude ask
- **WHEN** `ske13 ask` uses `@ske13/provider-claude`
- **THEN** the answer is streamed with adaptive thinking at the configured effort, prompt
  caching enabled on every turn, repository tools run through the SDK tool runner, and a
  refusal surfaced as an error that names the refusal category
