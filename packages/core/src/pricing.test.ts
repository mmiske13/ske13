import { describe, expect, it } from 'vitest';
import { actualCost, estimateCost, formatUsd, priceFor } from './pricing.js';

describe('pricing', () => {
  it('estimates a range from input tokens and effort', () => {
    // 5,374 input tokens on Opus 5.5 ($4 / $20 per MTok), effort high: 1,000–6,000 output tokens
    const c = estimateCost('claude-opus-5-5', 'high', 5_374)!;
    expect(c.low).toBeCloseTo(0.021496 + 0.02, 6);
    expect(c.high).toBeCloseTo(0.021496 + 0.12, 6);
    expect(formatUsd(c.low)).toBe('$0.04');
    expect(formatUsd(c.high)).toBe('$0.14');
  });

  it('uses the higher Haiku 5.5 tier above 100K input tokens', () => {
    const below = estimateCost('claude-haiku-5-5', 'low', 100_000)!;
    const above = estimateCost('claude-haiku-5-5', 'low', 100_001)!;
    expect(above.low).toBeGreaterThan(below.low * 4);
  });

  it('prices cache reads and writes from usage', () => {
    const cost = actualCost('claude-opus-5-5', {
      inputTokens: 1_000_000,
      outputTokens: 100_000,
      cacheCreationInputTokens: 1_000_000,
      cacheReadInputTokens: 1_000_000,
    })!;
    expect(cost).toBeCloseTo(4 + 5 + 0.4 + 2, 6);
  });

  it('handles unknown models, overrides and dated ids', () => {
    expect(estimateCost('some-other-model', 'high', 1000)).toBeUndefined();
    expect(priceFor('some-other-model', { 'some-other-model': { input: 1, output: 2 } })).toEqual({ input: 1, output: 2 });
    expect(priceFor('claude-opus-5-5-20261101')).toEqual(priceFor('claude-opus-5-5'));
    expect(priceFor('claude-opus-5-xyz')).toEqual(priceFor('claude-opus-5'));
  });

  it('formats small amounts', () => {
    expect(formatUsd(0)).toBe('$0.00');
    expect(formatUsd(0.004)).toBe('<$0.01');
    expect(formatUsd(1.234)).toBe('$1.23');
  });
});
