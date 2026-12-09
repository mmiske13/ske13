import { styleText } from 'node:util';

/**
 * Renders markdown for a terminal as it streams in, one complete line at a time:
 * headings, lists, quotes, code blocks, tables, rules and inline styles, wrapped to the
 * terminal width. No dependencies; anything it does not recognize prints as written.
 */

type Style = Parameters<typeof styleText>[0];

export interface MarkdownOptions {
  /** Emit ANSI styles. Without them the structure (bullets, wrapping, tables) is kept. */
  color: boolean;
  /** Wrap width in columns. */
  width: number;
  /** Receives rendered text. */
  write(text: string): void;
}

interface Word {
  text: string;
  styles: Style[];
}

// eslint-disable-next-line no-control-regex
const ANSI = /\x1b\[[0-9;]*m/g;
export const visibleLength = (s: string) => [...s.replace(ANSI, '')].length;

const INLINE =
  /(`+)([\s\S]+?)\1|\*\*([^*]+?)\*\*|__([^_]+?)__|(?<![\w*])\*([^*\s][^*]*?)\*(?![\w*])|(?<!\w)_([^_\s][^_]*?)_(?!\w)|\[([^\]]+)\]\(([^)\s]+)\)/g;

export class MarkdownRenderer {
  private buffer = '';
  private fence: { marker: string; lang: string } | undefined;
  private table: string[] = [];
  private blank = true;
  /** Leading-space widths of the open list levels, to nest items however the model indents. */
  private listIndents: number[] = [];

  constructor(private readonly opts: MarkdownOptions) {}

  write(chunk: string): void {
    this.buffer += chunk;
    let nl: number;
    while ((nl = this.buffer.indexOf('\n')) !== -1) {
      this.line(this.buffer.slice(0, nl));
      this.buffer = this.buffer.slice(nl + 1);
    }
  }

  end(): void {
    if (this.buffer) this.line(this.buffer);
    this.buffer = '';
    this.flushTable();
    if (this.fence) this.closeFence();
  }

  private paint(text: string, styles: Style[]): string {
    if (!this.opts.color || !styles.length || !text) return text;
    return styles.reduce((s, style) => styleText(style, s), text);
  }

  private out(line: string): void {
    this.opts.write(`${line}\n`);
    this.blank = line.trim() === '';
  }

  private line(raw: string): void {
    const line = raw.replace(/\r$/, '');

    if (this.fence) {
      if (line.trim().startsWith(this.fence.marker) && line.trim().replace(/[`~]/g, '') === '') return this.closeFence();
      return this.out(`  ${this.paint('│', ['dim'])} ${this.paint(line, ['yellow'])}`);
    }

    if (/^\s*\|.*\|\s*$/.test(line)) {
      this.table.push(line.trim());
      return;
    }
    this.flushTable();

    const fence = /^\s*(```+|~~~+)\s*([\w+-]*)/.exec(line);
    if (fence) {
      this.fence = { marker: fence[1]!, lang: fence[2] ?? '' };
      return this.out(`  ${this.paint(`╭─${this.fence.lang ? ` ${this.fence.lang}` : ''}`, ['dim'])}`);
    }

    if (!line.trim()) {
      if (!this.blank) this.out('');
      return;
    }

    const heading = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
    if (heading) {
      this.listIndents = [];
      const level = heading[1]!.length;
      if (!this.blank) this.out('');
      const styles: Style[] = level === 1 ? ['bold', 'cyan', 'underline'] : level === 2 ? ['bold', 'cyan'] : ['bold'];
      this.wrap(this.words(heading[2]!, styles), '', '');
      return;
    }

    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      return this.out(this.paint('─'.repeat(Math.min(this.opts.width, 60)), ['dim']));
    }

    const quote = /^\s*>\s?(.*)$/.exec(line);
    if (quote) {
      const bar = `${this.paint('│', ['dim'])} `;
      return this.wrap(this.words(quote[1]!, ['italic']), bar, bar);
    }

    const item = /^(\s*)([-*+]|\d+[.)])\s+(?:\[([ xX])\]\s+)?(.*)$/.exec(line);
    if (item) {
      const depth = this.listDepth(item[1]!.replace(/\t/g, '    ').length);
      const indent = '  ' + '   '.repeat(depth);
      const ordered = /\d/.test(item[2]!);
      let marker = ordered ? item[2]! : depth % 2 ? '◦' : '•';
      if (item[3] !== undefined) marker = item[3] === ' ' ? '☐' : '☑';
      const first = `${indent}${this.paint(marker, ordered ? ['dim'] : ['cyan'])} `;
      const rest = indent + ' '.repeat(visibleLength(marker) + 1);
      return this.wrap(this.words(item[4]!, []), first, rest);
    }

    this.listIndents = [];
    this.wrap(this.words(line.trim(), []), '', '');
  }

  private listDepth(spaces: number): number {
    while (this.listIndents.length && this.listIndents[this.listIndents.length - 1]! > spaces) this.listIndents.pop();
    if (this.listIndents[this.listIndents.length - 1] !== spaces) this.listIndents.push(spaces);
    return this.listIndents.length - 1;
  }

  private closeFence(): void {
    this.fence = undefined;
    this.out(`  ${this.paint('╰─', ['dim'])}`);
  }

  /** Splits a line into words, each carrying the inline styles that apply to it. */
  private words(text: string, base: Style[]): Word[] {
    const words: Word[] = [];
    const push = (s: string, styles: Style[]) => {
      for (const part of s.split(/(\s+)/)) {
        if (!part) continue;
        if (/^\s+$/.test(part)) words.push({ text: ' ', styles: [] });
        else words.push({ text: part, styles });
      }
    };
    let last = 0;
    for (const m of text.matchAll(INLINE)) {
      push(text.slice(last, m.index), base);
      if (m[2] !== undefined) push(m[2].trim(), [...base, 'cyan']);
      else if (m[3] !== undefined || m[4] !== undefined) push((m[3] ?? m[4])!, [...base, 'bold']);
      else if (m[5] !== undefined || m[6] !== undefined) push((m[5] ?? m[6])!, [...base, 'italic']);
      else if (m[7] !== undefined) {
        push(m[7], [...base, 'underline']);
        if (m[8] !== m[7]) push(` (${m[8]})`, [...base, 'dim']);
      }
      last = m.index + m[0].length;
    }
    push(text.slice(last), base);
    // Glue a space-free run (e.g. "`a`," or "**x**:") back into one unbreakable word.
    const merged: Word[][] = [];
    let current: Word[] = [];
    for (const w of words) {
      if (w.text === ' ') {
        if (current.length) merged.push(current);
        merged.push([w]);
        current = [];
      } else current.push(w);
    }
    if (current.length) merged.push(current);
    return merged.map((group) => ({
      text: group.map((w) => this.paint(w.text, w.styles)).join(''),
      styles: [],
    }));
  }

  /** Word-wraps to the width, with a prefix for the first line and one for the rest. */
  private wrap(words: Word[], first: string, rest: string): void {
    const width = Math.max(20, this.opts.width);
    let line = first;
    let lineHasText = false;
    let pendingSpace = false;
    for (const w of words) {
      if (w.text === ' ') {
        pendingSpace = lineHasText;
        continue;
      }
      const add = (pendingSpace ? 1 : 0) + visibleLength(w.text);
      if (lineHasText && visibleLength(line) + add > width) {
        this.out(line);
        line = rest + w.text;
      } else {
        line += (pendingSpace ? ' ' : '') + w.text;
      }
      lineHasText = true;
      pendingSpace = false;
    }
    if (lineHasText) this.out(line);
  }

  private flushTable(): void {
    if (!this.table.length) return;
    const rows = this.table
      .filter((r) => !/^\|?[\s:|-]+\|?$/.test(r) || !r.includes('-'))
      .map((r) =>
        r
          .replace(/^\||\|$/g, '')
          .split(/(?<!\\)\|/)
          .map((c) => c.trim()),
      );
    this.table = [];
    if (!rows.length) return;
    const cols = Math.max(...rows.map((r) => r.length));
    const cells = rows.map((r, i) =>
      Array.from({ length: cols }, (_, c) => this.words(r[c] ?? '', i === 0 ? ['bold'] : []).map((w) => w.text).join('')),
    );
    const widths = Array.from({ length: cols }, (_, c) => Math.max(...cells.map((r) => visibleLength(r[c]!))));
    const bar = (l: string, m: string, r: string) => this.paint(l + widths.map((w) => '─'.repeat(w + 2)).join(m) + r, ['dim']);
    const sep = this.paint('│', ['dim']);
    if (!this.blank) this.out('');
    this.out(bar('┌', '┬', '┐'));
    cells.forEach((r, i) => {
      this.out(sep + r.map((c, j) => ` ${c}${' '.repeat(widths[j]! - visibleLength(c))} `).join(sep) + sep);
      if (i === 0 && cells.length > 1) this.out(bar('├', '┼', '┤'));
    });
    this.out(bar('└', '┴', '┘'));
  }
}
