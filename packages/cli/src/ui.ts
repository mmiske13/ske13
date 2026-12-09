import { styleText } from 'node:util';

type Style = Parameters<typeof styleText>[0];
const useColor = process.stdout.isTTY && !process.env.NO_COLOR;
const paint = (style: Style, s: string) => (useColor ? styleText(style, s) : s);

export const ui = {
  bold: (s: string) => paint('bold', s),
  dim: (s: string) => paint('dim', s),
  green: (s: string) => paint('green', s),
  red: (s: string) => paint('red', s),
  yellow: (s: string) => paint('yellow', s),
  cyan: (s: string) => paint('cyan', s),
  ok: (s: string) => console.log(`${paint('green', '✔')} ${s}`),
  fail: (s: string) => console.log(`${paint('red', '✖')} ${s}`),
  warn: (s: string) => console.log(`${paint('yellow', '!')} ${s}`),
  info: (s: string) => console.log(`${paint('cyan', '›')} ${s}`),
  secs: (ms: number) => `${(ms / 1000).toFixed(1)}s`,
};

export class CliError extends Error {
  override name = 'CliError';
}

export interface UsageNumbers {
  inputTokens: number;
  outputTokens: number;
  cacheReadInputTokens?: number;
  cacheCreationInputTokens?: number;
}

/**
 * Token usage for a summary line. The API counts cache writes and reads apart from
 * `inputTokens`, so the total input is shown first, then how it splits.
 */
export function formatUsage(u: UsageNumbers): string {
  const write = u.cacheCreationInputTokens ?? 0;
  const read = u.cacheReadInputTokens ?? 0;
  const total = u.inputTokens + write + read;
  const parts = [write ? `${write.toLocaleString()} cache write` : '', read ? `${read.toLocaleString()} cache read` : ''].filter(Boolean);
  const split = parts.length ? ` (${[`${u.inputTokens.toLocaleString()} uncached`, ...parts].join(', ')})` : '';
  return `tokens: in ${total.toLocaleString()}${split}, out ${u.outputTokens.toLocaleString()}`;
}

/** A one-line activity indicator for an interactive terminal; a no-op elsewhere. */
export function spinner(label: string): { start(): void; stop(): void } {
  if (!process.stdout.isTTY) return { start() {}, stop() {} };
  const frames = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];
  let timer: NodeJS.Timeout | undefined;
  let i = 0;
  return {
    start() {
      if (timer) return;
      const draw = () => process.stdout.write(`\r  ${paint('cyan', frames[i++ % frames.length]!)} ${paint('dim', label)}`);
      draw();
      timer = setInterval(draw, 80);
    },
    stop() {
      if (!timer) return;
      clearInterval(timer);
      timer = undefined;
      process.stdout.write('\r\x1b[2K');
    },
  };
}

/** A dim horizontal rule as wide as the terminal (at most 100 columns). */
export function rule(): string {
  return paint('dim', '─'.repeat(Math.min(process.stdout.columns || 80, 100)));
}
