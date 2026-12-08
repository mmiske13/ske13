# Provider Interface

## Purpose
Keep model access behind one interface so providers other than Claude can be added later.

## Requirements

### Requirement: ReviewProvider contract
A provider SHALL implement `ReviewProvider { id: string; review(input: ReviewInput, options: ReviewOptions): Promise<ReviewResult> }`.
`ReviewResult` SHALL contain `findings`, `summary`, `model` and `usage { inputTokens, outputTokens }`.

#### Scenario: Provider swap
- **WHEN** a new provider implements `ReviewProvider`
- **THEN** `@ske13/core` runs it without any change to core code

### Requirement: Claude provider defaults
`@ske13/provider-claude` SHALL default to model `claude-opus-5-5` with effort `high`, use
structured outputs to obtain findings, enable prompt caching, and surface a model refusal
as an error that names the refusal category.

#### Scenario: Model override
- **WHEN** the project config sets `review.model`
- **THEN** that model id is sent to the API unchanged
