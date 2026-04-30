import { describe, expect, it, vi } from 'vitest';
import { wrapClaudeError } from '../../src/infra/error-wrap.js';
import { RunnelError } from '../../src/infra/logger.js';

vi.spyOn(console, 'log').mockImplementation(() => undefined);

describe('wrapClaudeError', () => {
  it('wraps CLAUDE_EXEC_FAILED as the given phase code', () => {
    const inner = new RunnelError('CLAUDE_EXEC_FAILED', 'exit 1 stderr: boom');
    let caught: RunnelError | undefined;
    try {
      wrapClaudeError('REVIEW_FIX_FAILED', inner);
    } catch (e) {
      caught = e as RunnelError;
    }
    expect(caught).toBeInstanceOf(RunnelError);
    expect(caught?.code).toBe('REVIEW_FIX_FAILED');
  });

  it('wraps CLAUDE_IS_ERROR as the given phase code', () => {
    const inner = new RunnelError(
      'CLAUDE_IS_ERROR',
      'claude reported is_error',
    );
    let caught: RunnelError | undefined;
    try {
      wrapClaudeError('REVIEW_MERGE_FAILED', inner);
    } catch (e) {
      caught = e as RunnelError;
    }
    expect(caught).toBeInstanceOf(RunnelError);
    expect(caught?.code).toBe('REVIEW_MERGE_FAILED');
  });

  it('strips the code prefix from the message exactly once', () => {
    const inner = new RunnelError('CLAUDE_EXEC_FAILED', 'exit 1 stderr: boom');
    // inner.message is "CLAUDE_EXEC_FAILED: exit 1 stderr: boom"
    let caught: RunnelError | undefined;
    try {
      wrapClaudeError('REVIEW_FIX_FAILED', inner);
    } catch (e) {
      caught = e as RunnelError;
    }
    // The resulting message should be "REVIEW_FIX_FAILED: exit 1 stderr: boom"
    // — NOT "REVIEW_FIX_FAILED: CLAUDE_EXEC_FAILED: exit 1 stderr: boom"
    expect(caught?.message).toBe('REVIEW_FIX_FAILED: exit 1 stderr: boom');
    expect(caught?.message).not.toContain('CLAUDE_EXEC_FAILED');
  });

  it('strips CLAUDE_IS_ERROR prefix from message', () => {
    const inner = new RunnelError(
      'CLAUDE_IS_ERROR',
      'result.is_error was true',
    );
    let caught: RunnelError | undefined;
    try {
      wrapClaudeError('TASK_AGENT_FAILED', inner);
    } catch (e) {
      caught = e as RunnelError;
    }
    expect(caught?.message).toBe('TASK_AGENT_FAILED: result.is_error was true');
    expect(caught?.message).not.toContain('CLAUDE_IS_ERROR');
  });

  it('passes through other RunnelError codes unchanged', () => {
    const other = new RunnelError('TASK_NO_CHANGES', 'no staged changes');
    let caught: unknown;
    try {
      wrapClaudeError('REVIEW_FIX_FAILED', other);
    } catch (e) {
      caught = e;
    }
    expect(caught).toBe(other);
    expect((caught as RunnelError).code).toBe('TASK_NO_CHANGES');
  });

  it('passes through non-RunnelError throws unchanged', () => {
    const plain = new Error('something unexpected');
    let caught: unknown;
    try {
      wrapClaudeError('REVIEW_FIX_FAILED', plain);
    } catch (e) {
      caught = e;
    }
    expect(caught).toBe(plain);
  });

  it('passes through non-Error throws unchanged', () => {
    const str = 'raw string throw';
    let caught: unknown;
    try {
      wrapClaudeError('REVIEW_FIX_FAILED', str);
    } catch (e) {
      caught = e;
    }
    expect(caught).toBe(str);
  });
});
