import { describe, expect, it } from 'vitest';
import { buildAskMessage, buildAskSystemPrompt, buildSystemPrompt, buildUserMessage } from './prompt.js';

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

describe('ask prompts', () => {
  it('adds the rules section only when there are rules', () => {
    expect(buildAskSystemPrompt('')).not.toContain('# Developer rules');
    expect(buildAskSystemPrompt('USE SIGNALS')).toContain('USE SIGNALS');
  });

  it('tells the model to read the code only when it can', () => {
    expect(buildAskSystemPrompt('', { canExplore: true })).toContain('read_file');
    expect(buildAskSystemPrompt('')).not.toContain('read_file');
  });

  it('lists skills by name and description only', () => {
    const prompt = buildAskSystemPrompt('', { skills: [{ name: 'ngrx', description: 'NgRx patterns' }] });
    expect(prompt).toContain('- ngrx: NgRx patterns');
    expect(prompt).toContain('load_skill');
    expect(buildAskSystemPrompt('')).not.toContain('# Skills');
  });

  it('sends only the question when there is no project or files', () => {
    const msg = buildAskMessage({ question: 'Which architecture?', files: [], rules: '', projectContext: '' });
    expect(msg).toBe('<question>\nWhich architecture?\n</question>');
  });

  it('puts context and numbered files before the question', () => {
    const msg = buildAskMessage({
      question: 'Is this ok?',
      rules: '',
      projectContext: 'Project: shop',
      files: [{ path: 'cart.ts', status: 'existing', content: 'a\nb' }],
    });
    expect(msg.indexOf('<project_context>')).toBeLessThan(msg.indexOf('<files>'));
    expect(msg.indexOf('<files>')).toBeLessThan(msg.indexOf('<question>'));
    expect(msg).toContain('   2| b');
  });
});
