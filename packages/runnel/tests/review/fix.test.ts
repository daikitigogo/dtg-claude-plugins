import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  ClaudeResult,
  ReviewConfig,
  RunContext,
} from '../../src/types.js';

vi.mock('../../src/infra/claude.js', () => ({
  runClaude: vi.fn(),
}));

vi.mock('../../src/infra/git.js', () => ({
  gitAdd: vi.fn(),
  gitHasStagedChanges: vi.fn(),
  gitCommit: vi.fn(),
}));

import { runClaude } from '../../src/infra/claude.js';
import { gitAdd, gitCommit, gitHasStagedChanges } from '../../src/infra/git.js';
import { RunnelError } from '../../src/infra/logger.js';
import { buildFixPrompt, runFixAndCommit } from '../../src/review/fix.js';

const mockRunClaude = vi.mocked(runClaude);
const mockGitAdd = vi.mocked(gitAdd);
const mockGitHasStagedChanges = vi.mocked(gitHasStagedChanges);
const mockGitCommit = vi.mocked(gitCommit);

function mockClaudeResult(overrides?: Partial<ClaudeResult>): ClaudeResult {
  return {
    durationMs: 1000,
    costUsd: 0.01,
    inputTokens: 100,
    outputTokens: 50,
    numTurns: 1,
    sessionId: 'session-fixture',
    ...overrides,
  };
}

const mergeOutputWithPlan = [
  'FAIL:critical,high',
  '## Consolidated findings',
  'Finding details here',
  '## Action plan',
  '- file1.ts: fix the bug',
  '- file2.ts: update the test',
].join('\n');

const mergeOutputWithoutPlan = 'FAIL:critical\nFinding 1\nFinding 2';

describe('buildFixPrompt', () => {
  it('uses fix template when action plan exists', () => {
    const prompt = buildFixPrompt(mergeOutputWithPlan, 'some context');

    // Should contain plan content from template
    expect(prompt).toContain('- file1.ts: fix the bug');
    expect(prompt).toContain('- file2.ts: update the test');
    // Should contain accumulated context
    expect(prompt).toContain('some context');
    // Should contain template framing
    expect(prompt).toContain('Do not re-evaluate');
  });

  it('uses (none) when accumulated context is empty', () => {
    const prompt = buildFixPrompt(mergeOutputWithPlan, '');
    expect(prompt).toContain('(none)');
  });

  it('falls back to verdict-stripped content when no action plan', () => {
    const prompt = buildFixPrompt(mergeOutputWithoutPlan, 'context');

    // Should be the merge output minus the first (verdict) line
    expect(prompt).toBe('Finding 1\nFinding 2');
    // Should NOT contain template framing (fallback mode)
    expect(prompt).not.toContain('Do not re-evaluate');
  });
});

describe('runFixAndCommit', () => {
  let ctx: RunContext;
  const cfg: ReviewConfig = {
    rejectOn: ['critical'],
    fixAgent: 'fix-agent',
    fixMaxTurns: 8,
  };

  beforeEach(() => {
    const tmpDir = join(tmpdir(), `runnel-test-fix-${Date.now()}`);
    const logsDir = join(tmpDir, 'logs');
    mkdirSync(logsDir, { recursive: true });

    ctx = {
      runDir: tmpDir,
      logsDir,
      statusFile: join(tmpDir, 'status.json'),
      startHash: 'abc123',
      flow: 'impl',
    };

    vi.clearAllMocks();
    mockGitHasStagedChanges.mockReturnValue(true);
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('invokes Claude with fix template prompt when action plan exists', () => {
    mockRunClaude.mockReturnValue(mockClaudeResult());

    runFixAndCommit({
      cfg,
      ctx,
      mergeLogContent: mergeOutputWithPlan,
      retry: 1,
      accumulatedContext: 'prior context',
    });

    expect(mockRunClaude).toHaveBeenCalledOnce();
    const callOpts = mockRunClaude.mock.calls[0][0];
    expect(callOpts.prompt).toContain('Do not re-evaluate');
    expect(callOpts.prompt).toContain('- file1.ts: fix the bug');
    expect(callOpts.prompt).toContain('prior context');
    expect(callOpts.agent).toBe('fix-agent');
    expect(callOpts.maxTurns).toBe(8);
    expect(callOpts.logFile).toBe(join(ctx.logsDir, 'review-fix-1.log'));
  });

  it('falls back to stripped merge output when no action plan', () => {
    mockRunClaude.mockReturnValue(mockClaudeResult());

    runFixAndCommit({
      cfg,
      ctx,
      mergeLogContent: mergeOutputWithoutPlan,
      retry: 1,
    });

    const callOpts = mockRunClaude.mock.calls[0][0];
    expect(callOpts.prompt).toBe('Finding 1\nFinding 2');
    expect(callOpts.prompt).not.toContain('FAIL');
  });

  it('commits when there are staged changes', () => {
    mockRunClaude.mockReturnValue(mockClaudeResult());

    runFixAndCommit({
      cfg,
      ctx,
      mergeLogContent: mergeOutputWithPlan,
      retry: 2,
    });

    expect(mockGitAdd).toHaveBeenCalledOnce();
    expect(mockGitHasStagedChanges).toHaveBeenCalledOnce();
    expect(mockGitCommit).toHaveBeenCalledWith('runnel: review-fix-2');
  });

  it('throws RunnelError with code REVIEW_FIX_FAILED when review fix produces no staged changes', () => {
    mockGitHasStagedChanges.mockReturnValue(false);
    mockRunClaude.mockReturnValue(mockClaudeResult());

    let caught: RunnelError | undefined;
    try {
      runFixAndCommit({
        cfg,
        ctx,
        mergeLogContent: mergeOutputWithPlan,
        retry: 1,
      });
    } catch (e) {
      caught = e as RunnelError;
    }
    expect(caught).toBeInstanceOf(RunnelError);
    expect(caught?.code).toBe('REVIEW_FIX_FAILED');

    expect(mockGitAdd).toHaveBeenCalledOnce();
    expect(mockGitCommit).not.toHaveBeenCalled();
  });

  it('re-throws claude exec errors as REVIEW_FIX_FAILED without double code prefix', () => {
    mockRunClaude.mockImplementation(() => {
      throw new RunnelError(
        'CLAUDE_EXEC_FAILED',
        'claude execution failed (exit code: 1)',
      );
    });

    let caught: RunnelError | undefined;
    try {
      runFixAndCommit({
        cfg,
        ctx,
        mergeLogContent: mergeOutputWithPlan,
        retry: 1,
      });
    } catch (e) {
      caught = e as RunnelError;
    }
    expect(caught?.code).toBe('REVIEW_FIX_FAILED');
    expect(caught?.message).toBe(
      'REVIEW_FIX_FAILED: claude execution failed (exit code: 1)',
    );
    expect(caught?.message).not.toContain('CLAUDE_EXEC_FAILED');
  });

  it('re-throws claude is_error errors as REVIEW_FIX_FAILED without double code prefix', () => {
    mockRunClaude.mockImplementation(() => {
      throw new RunnelError('CLAUDE_IS_ERROR', 'claude reported is_error');
    });

    let caught: RunnelError | undefined;
    try {
      runFixAndCommit({
        cfg,
        ctx,
        mergeLogContent: mergeOutputWithPlan,
        retry: 1,
      });
    } catch (e) {
      caught = e as RunnelError;
    }
    expect(caught?.code).toBe('REVIEW_FIX_FAILED');
    expect(caught?.message).toBe('REVIEW_FIX_FAILED: claude reported is_error');
    expect(caught?.message).not.toContain('CLAUDE_IS_ERROR');
  });

  it('returns the ClaudeResult from runClaude', () => {
    const expected = mockClaudeResult({
      durationMs: 3500,
      costUsd: 0.07,
      inputTokens: 350,
    });
    mockRunClaude.mockReturnValue(expected);

    const result = runFixAndCommit({
      cfg,
      ctx,
      mergeLogContent: mergeOutputWithPlan,
      retry: 1,
    });

    expect(result).toEqual(expected);
  });
});
