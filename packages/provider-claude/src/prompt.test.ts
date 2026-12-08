import { describe, expect, it } from 'vitest';
import { buildSystemPrompt, buildUserMessage } from './prompt.js';

describe('prompts', () => {
  it('keeps rules in the stable system prompt', () => {
    expect(buildSystemPrompt('MY RULES')).toContain('MY RULES');
  });

  it('builds a numbered audit message without a diff', () => {
    const msg = buildUserMessage({
      mode: 'audit',
      diff: '',
      rules: '',
      projectContext: 'Project: app',
      files: [{ path: 'a.ts', status: 'existing', content: 'const a = 1;\nconst b = 2;' }],
    });
    expect(msg).toContain('Mode: audit');
    expect(msg).toContain('   2| const b = 2;');
    expect(msg).not.toContain('<diff>');
  });

  it('builds a diff message in diff mode', () => {
    const msg = buildUserMessage({ mode: 'diff', diff: '+x', rules: '', projectContext: '', files: [] });
    expect(msg).toContain('Mode: diff');
    expect(msg).toContain('<diff>\n+x\n</diff>');
  });
});
