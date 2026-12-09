import { describe, expect, it } from 'vitest';
import { MarkdownRenderer, visibleLength } from './markdown.js';

function render(md: string, opts: { width?: number; chunk?: number; color?: boolean } = {}): string {
  let out = '';
  const r = new MarkdownRenderer({ color: opts.color ?? false, width: opts.width ?? 80, write: (t) => (out += t) });
  const size = opts.chunk ?? md.length;
  for (let i = 0; i < md.length; i += size) r.write(md.slice(i, i + size));
  r.end();
  return out;
}

describe('MarkdownRenderer', () => {
  it('renders headings, bullets and inline styles without markers', () => {
    const out = render('# Auth\n\nUses **NgRx** and `authInterceptor`.\n- one\n  - nested\n1. first\n');
    expect(out).toContain('Auth\n');
    expect(out).not.toContain('#');
    expect(out).toContain('Uses NgRx and authInterceptor.');
    expect(out).toContain('  • one');
    expect(out).toContain('     ◦ nested');
    expect(out).toContain('  1. first');
  });

  it('nests by relative indent, whatever width the model uses', () => {
    const two = render('- a\n  - b\n    - c\n');
    const four = render('- a\n    - b\n        - c\n');
    expect(two).toBe(four);
    expect(two).toContain('        • c');
  });

  it('gives the same result however the stream is chunked', () => {
    const md = '## Flow\n\n- **Login** calls `AuthService.login()`\n\n```ts\nconst a = 1;\n```\nDone.';
    expect(render(md, { chunk: 3 })).toBe(render(md));
  });

  it('keeps code blocks verbatim inside a gutter', () => {
    const out = render('```ts\nconst  x = **1**;\n```\n');
    expect(out).toContain('╭─ ts');
    expect(out).toContain('│ const  x = **1**;');
    expect(out).toContain('╰─');
  });

  it('wraps long list items with a hanging indent', () => {
    const out = render(`- ${'word '.repeat(30)}`, { width: 40 });
    const lines = out.trimEnd().split('\n');
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.every((l) => visibleLength(l) <= 40)).toBe(true);
    expect(lines[1]).toMatch(/^ {4}word/);
  });

  it('draws tables with aligned columns', () => {
    const out = render('| File | Role |\n|---|---|\n| auth.guard.ts | guard |\n');
    expect(out).toContain('┌');
    expect(out).toContain('│ File          │ Role  │');
    expect(out).toContain('│ auth.guard.ts │ guard │');
    expect(out).not.toContain('---');
  });

  it('measures width without ANSI codes when colored', () => {
    const out = render(`**${'bold '.repeat(20)}**`, { width: 30, color: true });
    expect(out.trimEnd().split('\n').every((l) => visibleLength(l) <= 30)).toBe(true);
  });

  it('turns links into text plus url', () => {
    expect(render('See [docs](https://angular.dev).')).toContain('See docs (https://angular.dev).');
  });
});
