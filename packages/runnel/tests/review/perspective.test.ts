import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ClaudeResult, Review, RunContext } from '../../src/types.js';

vi.mock('../../src/infra/claude.js', () => ({
  runClaudeAsync: vi.fn(),
}));

import { runClaudeAsync } from '../../src/infra/claude.js';
import { runReviewPerspectives } from '../../src/review/perspective.js';

const mockRunClaudeAsync = vi.mocked(runClaudeAsync);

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

describe('runReviewPerspectives', () => {
  let tmpDir: string;
  let ctx: RunContext;
  let review: Review;

  beforeEach(() => {
    tmpDir = join(tmpdir(), `runnel-test-perspective-${Date.now()}`);
    const runDir = join(tmpDir, 'run');
    const logsDir = join(runDir, 'logs');
    mkdirSync(logsDir, { recursive: true });

    ctx = {
      runDir,
      logsDir,
      outputsDir: join(runDir, 'outputs'),
      contextDir: join(runDir, 'context'),
      statusFile: join(runDir, 'status.json'),
      startHash: 'abc123',
      flow: 'impl',
    };

    review = {
      maxTurns: 10,
      reviewers: ['runnel:reviewer-security', 'runnel:reviewer-quality'],
    };

    vi.clearAllMocks();
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('invokes runClaudeAsync for each review agent with correct options', async () => {
    mockRunClaudeAsync.mockResolvedValue(mockClaudeResult());

    await runReviewPerspectives({
      review,
      ctx,
      retry: 0,
      diffContent: 'diff content here',
    });

    expect(mockRunClaudeAsync).toHaveBeenCalledTimes(2);

    expect(mockRunClaudeAsync).toHaveBeenCalledWith({
      agent: 'runnel:reviewer-security',
      maxTurns: 10,
      prompt: expect.stringContaining('diff content here'),
      logFile: join(ctx.logsDir, 'review-security-r0.log'),
      model: undefined,
      tools: ['Read', 'Grep', 'Glob', 'Bash'],
    });

    expect(mockRunClaudeAsync).toHaveBeenCalledWith({
      agent: 'runnel:reviewer-quality',
      maxTurns: 10,
      prompt: expect.stringContaining('diff content here'),
      logFile: join(ctx.logsDir, 'review-quality-r0.log'),
      model: undefined,
      tools: undefined,
    });
  });

  it('includes diff content in the prompt', async () => {
    mockRunClaudeAsync.mockResolvedValue(mockClaudeResult());

    await runReviewPerspectives({
      review,
      ctx,
      retry: 0,
      diffContent: 'my-diff-content',
    });

    const firstPrompt = mockRunClaudeAsync.mock.calls[0][0].prompt;
    expect(firstPrompt).toContain('my-diff-content');
    expect(firstPrompt).toContain('```diff');
  });

  it('returns ReviewLog array with correct agent names and file paths', async () => {
    mockRunClaudeAsync.mockResolvedValue(mockClaudeResult());

    const result = await runReviewPerspectives({
      review,
      ctx,
      retry: 1,
      diffContent: 'diff',
    });

    expect(result.logs).toEqual([
      {
        agent: 'runnel:reviewer-security',
        file: join(ctx.logsDir, 'review-security-r1.log'),
      },
      {
        agent: 'runnel:reviewer-quality',
        file: join(ctx.logsDir, 'review-quality-r1.log'),
      },
    ]);
  });

  it('uses retry number in log file names', async () => {
    mockRunClaudeAsync.mockResolvedValue(mockClaudeResult());

    await runReviewPerspectives({
      review,
      ctx,
      retry: 3,
      diffContent: 'diff',
    });

    expect(mockRunClaudeAsync.mock.calls[0][0].logFile).toContain('r3.log');
  });

  it('returns results map with suffix-keyed ClaudeResult entries', async () => {
    const secResult = mockClaudeResult({ durationMs: 1200, costUsd: 0.02 });
    const qualResult = mockClaudeResult({ durationMs: 800, costUsd: 0.01 });

    mockRunClaudeAsync
      .mockResolvedValueOnce(secResult)
      .mockResolvedValueOnce(qualResult);

    const { results } = await runReviewPerspectives({
      review,
      ctx,
      retry: 0,
      diffContent: 'diff',
    });

    expect(results).toEqual({
      security: secResult,
      quality: qualResult,
    });
  });

  it('runs all review agents concurrently via Promise.all', async () => {
    const callOrder: string[] = [];

    mockRunClaudeAsync.mockImplementation((opts) => {
      callOrder.push(opts.logFile);
      return Promise.resolve(mockClaudeResult());
    });

    await runReviewPerspectives({
      review,
      ctx,
      retry: 0,
      diffContent: 'diff',
    });

    // Both should have been called (Promise.all fires all at once)
    expect(mockRunClaudeAsync).toHaveBeenCalledTimes(2);
    expect(callOrder).toHaveLength(2);
  });

  it('passes model from context to runClaudeAsync', async () => {
    ctx.model = 'opus';
    mockRunClaudeAsync.mockResolvedValue(mockClaudeResult());

    await runReviewPerspectives({
      review,
      ctx,
      retry: 0,
      diffContent: 'diff',
    });

    expect(mockRunClaudeAsync.mock.calls[0][0].model).toBe('opus');
  });

  it('re-throws CLAUDE_EXEC_FAILED as REVIEW_PERSPECTIVE_FAILED', async () => {
    const { RunnelError } = await import('../../src/infra/logger.js');
    mockRunClaudeAsync.mockRejectedValue(
      new RunnelError(
        'CLAUDE_EXEC_FAILED',
        'claude execution failed (exit code: 1)',
      ),
    );

    let caught: InstanceType<typeof RunnelError> | undefined;
    try {
      await runReviewPerspectives({
        review: { reviewers: ['runnel:reviewer-security'] },
        ctx,
        retry: 0,
        diffContent: 'diff',
      });
    } catch (e) {
      caught = e as InstanceType<typeof RunnelError>;
    }
    expect(caught).toBeInstanceOf(RunnelError);
    expect(caught?.code).toBe('REVIEW_PERSPECTIVE_FAILED');
  });

  it('re-throws CLAUDE_IS_ERROR as REVIEW_PERSPECTIVE_FAILED', async () => {
    const { RunnelError } = await import('../../src/infra/logger.js');
    mockRunClaudeAsync.mockRejectedValue(
      new RunnelError('CLAUDE_IS_ERROR', 'claude reported is_error'),
    );

    let caught: InstanceType<typeof RunnelError> | undefined;
    try {
      await runReviewPerspectives({
        review: { reviewers: ['runnel:reviewer-security'] },
        ctx,
        retry: 0,
        diffContent: 'diff',
      });
    } catch (e) {
      caught = e as InstanceType<typeof RunnelError>;
    }
    expect(caught?.code).toBe('REVIEW_PERSPECTIVE_FAILED');
  });
});
