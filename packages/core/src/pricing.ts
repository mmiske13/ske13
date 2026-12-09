import type { ReviewResult, ReviewSettings } from './types.js';

/** USD per million tokens. */
export interface ModelPrice {
  input: number;
  output: number;
  /** Prompt-size tier, e.g. Haiku 5.5 costs more above 100K input tokens. */
  above?: { inputTokens: number; input: number; output: number };
}

/**
 * Claude API list prices (first-party API), as of 2026-11.
 * Override or extend per project with `review.pricing` in config.json.
 */
export const PRICES: Record<string, ModelPrice> = {
  'claude-fable-5-2': { input: 8, output: 40 },
  'claude-fable-5-1': { input: 10, output: 50 },
  'claude-fable-5': { input: 10, output: 50 },
  'claude-opus-5-5': { input: 4, output: 20 },
  'claude-opus-5': { input: 5, output: 25 },
  'claude-opus-4-8': { input: 5, output: 25 },
  'claude-opus-4-7': { input: 5, output: 25 },
  'claude-opus-4-6': { input: 5, output: 25 },
  'claude-sonnet-5-5': { input: 2, output: 10 },
  'claude-sonnet-5': { input: 2, output: 10 },
  'claude-sonnet-4-6': { input: 3, output: 15 },
  'claude-haiku-5-5': { input: 0.1, output: 0.5, above: { inputTokens: 100_000, input: 0.5, output: 2.5 } },
  'claude-haiku-4-5': { input: 1, output: 5 },
};

/** Cache writes cost 1.25x and cache reads 0.1x the base input price. */
const CACHE_WRITE = 1.25;
const CACHE_READ = 0.1;

/**
 * Output tokens a review typically produces, including thinking (billed as output).
 * Wider at higher effort, because the model thinks longer.
 */
const OUTPUT_RANGE: Record<ReviewSettings['effort'], [number, number]> = {
  low: [500, 3_000],
  medium: [800, 4_000],
  high: [1_000, 6_000],
  xhigh: [2_000, 10_000],
  max: [3_000, 16_000],
};

/**
 * Output tokens a free-form answer (`ske13 ask`) typically produces, including thinking.
 * Answers are prose, so they run longer than a list of findings.
 */
export const ASK_OUTPUT_RANGE: Record<ReviewSettings['effort'], [number, number]> = {
  low: [800, 4_000],
  medium: [1_500, 6_000],
  high: [2_000, 9_000],
  xhigh: [3_000, 14_000],
  max: [4_000, 20_000],
};

export type PriceOverrides = ReviewSettings['pricing'];

/** Exact id first, then a known id the reported model starts with (e.g. a dated snapshot). */
export function priceFor(model: string, overrides?: PriceOverrides): ModelPrice | undefined {
  const exact = overrides?.[model] ?? PRICES[model];
  if (exact) return exact;
  const prefix = Object.keys(PRICES)
    .filter((id) => model.startsWith(id))
    .sort((a, b) => b.length - a.length)[0];
  return prefix ? PRICES[prefix] : undefined;
}

function rates(price: ModelPrice, promptTokens: number): { input: number; output: number } {
  return price.above && promptTokens > price.above.inputTokens ? price.above : price;
}

export interface CostEstimate {
  low: number;
  high: number;
  outputTokens: [number, number];
}

/** Estimated USD cost of one review (or, with ASK_OUTPUT_RANGE, one answer) before sending it. Undefined when the model has no known price. */
export function estimateCost(
  model: string,
  effort: ReviewSettings['effort'],
  inputTokens: number,
  overrides?: PriceOverrides,
  outputRange: Record<ReviewSettings['effort'], [number, number]> = OUTPUT_RANGE,
): CostEstimate | undefined {
  const price = priceFor(model, overrides);
  if (!price) return undefined;
  const r = rates(price, inputTokens);
  const [outLow, outHigh] = outputRange[effort];
  const inputCost = (inputTokens * r.input) / 1e6;
  return {
    low: inputCost + (outLow * r.output) / 1e6,
    high: inputCost + (outHigh * r.output) / 1e6,
    outputTokens: [outLow, outHigh],
  };
}

/** USD cost of a finished review from the API's usage numbers, at list prices. */
export function actualCost(model: string, usage: ReviewResult['usage'], overrides?: PriceOverrides): number | undefined {
  const price = priceFor(model, overrides);
  if (!price) return undefined;
  const write = usage.cacheCreationInputTokens ?? 0;
  const read = usage.cacheReadInputTokens ?? 0;
  const r = rates(price, usage.inputTokens + write + read);
  const micro =
    usage.inputTokens * r.input + write * r.input * CACHE_WRITE + read * r.input * CACHE_READ + usage.outputTokens * r.output;
  return micro / 1e6;
}

export function formatUsd(amount: number): string {
  if (amount === 0) return '$0.00';
  if (amount < 0.01) return '<$0.01';
  return '$' + amount.toFixed(2);
}

export interface AskExploreBudget {
  /** Most repository tool calls in one run. */
  maxToolCalls: number;
  /** Most tokens all tool results may add, from the read budget in characters. */
  readTokens: number;
}

/** Output tokens per exploring turn: a short think and the tool calls. */
const EXPLORE_TURN_OUTPUT = 400;
/** Tool calls the model typically makes per turn, running independent ones in parallel. */
const CALLS_PER_TURN = 2.5;

/**
 * Estimated USD cost of `ske13 ask`. Low: answered in one turn without tools. High: the whole
 * read budget used across the turn limit, with each turn re-reading the cached conversation
 * (0.1x) and writing what is new to the cache (1.25x).
 */
export function estimateAskCost(
  model: string,
  effort: ReviewSettings['effort'],
  inputTokens: number,
  explore: AskExploreBudget | undefined,
  overrides?: PriceOverrides,
): CostEstimate | undefined {
  const single = estimateCost(model, effort, inputTokens, overrides, ASK_OUTPUT_RANGE);
  if (!single || !explore || explore.maxToolCalls <= 0) return single;
  const price = priceFor(model, overrides)!;
  const turns = Math.max(1, Math.ceil(explore.maxToolCalls / CALLS_PER_TURN));
  const perTurn = explore.readTokens / turns;
  const r = rates(price, inputTokens + explore.readTokens);

  let inputCost = inputTokens * CACHE_WRITE * r.input;
  for (let t = 1; t <= turns; t++) {
    const cached = inputTokens + perTurn * (t - 1);
    inputCost += cached * CACHE_READ * r.input + perTurn * CACHE_WRITE * r.input;
  }
  const [, finalOut] = ASK_OUTPUT_RANGE[effort];
  const outputTokens = turns * EXPLORE_TURN_OUTPUT + finalOut;
  return {
    low: single.low,
    high: (inputCost + outputTokens * r.output) / 1e6,
    outputTokens: [single.outputTokens[0], outputTokens],
  };
}
