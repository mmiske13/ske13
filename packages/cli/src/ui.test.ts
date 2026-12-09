import { describe, expect, it } from 'vitest';
import { formatUsage } from './ui.js';

describe('formatUsage', () => {
  it('counts cache writes and reads in the input total', () => {
    expect(formatUsage({ inputTokens: 4, outputTokens: 1326, cacheCreationInputTokens: 1452 })).toBe(
      'tokens: in 1,456 (4 uncached, 1,452 cache write), out 1,326',
    );
  });

  it('stays short without caching', () => {
    expect(formatUsage({ inputTokens: 900, outputTokens: 50 })).toBe('tokens: in 900, out 50');
  });
});
