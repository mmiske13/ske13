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
