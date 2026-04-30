import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  ClaudeResult,
  Review,
  ReviewLog,
  ReviewMetrics,
  RunContext,
  RunStatus,
} from '../../src/types.js';

vi.mock('../../src/infra/git.js', () => ({
  gitDiff: vi.fn(),
  gitRevParseHead: vi.fn(),
}));

vi.mock('../../src/status/status.js', () => ({
  isStopRequested: vi.fn(),
  readStatus: vi.fn(),
  setReviewStatus: vi.fn(),
  setReviewPhase: vi.fn(),
  setReviewError: vi.fn(),
  setReviewLogs: vi.fn(),
  setReviewMetrics: vi.fn(),
}));

vi.mock('../../src/review/perspective.js', () => ({
  runReviewPerspectives: vi.fn(),
}));

vi.mock('../../src/review/merge.js', () => ({
  runMerge: vi.fn(),
}));

vi.mock('../../src/review/verdict.js', () => ({
  handleVerdict: vi.fn(),
}));

vi.mock('../../src/review/fix.js', () => ({
  runFixAndCommit: vi.fn(),
}));

vi.mock('../../src/context/summary.js', () => ({
  loadAccumulatedContext: vi.fn(),
}));

vi.mock('node:fs', async () => {
  const actual = await vi.importActual<typeof import('node:fs')>('node:fs');
  return { ...actual, readFileSync: vi.fn() };
});

import { loadAccumulatedContext } from '../../src/context/summary.js';
import { gitDiff, gitRevParseHead } from '../../src/infra/git.js';
import { RunnelError } from '../../src/infra/logger.js';
import { runFixAndCommit } from '../../src/review/fix.js';
import { runMerge } from '../../src/review/merge.js';
import { runReviewPerspectives } from '../../src/review/perspective.js';
import { extractReviewConfig, runReview } from '../../src/review/runner.js';
import { handleVerdict } from '../../src/review/verdict.js';
import {
  isStopRequested,
  readStatus,
  setReviewError,
  setReviewLogs,
  setReviewMetrics,
  setReviewPhase,
  setReviewStatus,
} from '../../src/status/status.js';

const mockGitDiff = vi.mocked(gitDiff);
const mockGitRevParseHead = vi.mocked(gitRevParseHead);
const mockIsStopRequested = vi.mocked(isStopRequested);
const mockReadStatus = vi.mocked(readStatus);
const mockSetReviewStatus = vi.mocked(setReviewStatus);
const mockSetReviewPhase = vi.mocked(setReviewPhase);
const mockSetReviewError = vi.mocked(setReviewError);
const mockSetReviewLogs = vi.mocked(setReviewLogs);
const mockSetReviewMetrics = vi.mocked(setReviewMetrics);
const mockRunReviewPerspectives = vi.mocked(runReviewPerspectives);
const mockRunMerge = vi.mocked(runMerge);
const mockHandleVerdict = vi.mocked(handleVerdict);
const mockRunFixAndCommit = vi.mocked(runFixAndCommit);
const mockReadFileSync = vi.mocked(readFileSync);
const mockLoadAccumulatedContext = vi.mocked(loadAccumulatedContext);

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

function mockPerspectiveResult(
  logs: ReviewLog[],
  results: Record<string, ClaudeResult>,
) {
  return { logs, results };
}

function makeBaseStatus(overrides: Partial<RunStatus> = {}): RunStatus {
  return {
    run_id: 'run-test',
    stop_requested: false,
    start_hash: 'start-hash',
    tasks: [],
    review_status: 'pending',
    ...overrides,
  };
}

function makeEmptyMetrics(): ReviewMetrics {
  return {
    durationMs: 0,
    costUsd: 0,
    inputTokens: 0,
    outputTokens: 0,
    retryCount: 0,
    fixCount: 0,
    rounds: [],
  };
}

describe('extractReviewConfig', () => {
  it('extracts flat config from Review with all fields', () => {
    const review: Review = {
      maxTurns: 10,
      reject: {
        on: ['critical', 'high'],
        maxRetries: 3,
        fix: {
          agent: 'fix-agent',
          maxTurns: 5,
        },
      },
      reviewers: [],
    };

    const cfg = extractReviewConfig(review);

    expect(cfg).toEqual({
      rejectOn: ['critical', 'high'],
      maxRetries: 3,
      fixAgent: 'fix-agent',
      fixMaxTurns: 5,
    });
  });

  it('defaults optional fields when not provided', () => {
    const review: Review = {
      reviewers: [],
    };

    const cfg = extractReviewConfig(review);

    expect(cfg).toEqual({
      rejectOn: [],
      maxRetries: undefined,
      fixAgent: undefined,
      fixMaxTurns: undefined,
    });
  });
});

describe('runReview', () => {
  const ctx: RunContext = {
    runDir: '/mock/run',
    logsDir: '/mock/run/logs',
    outputsDir: '/mock/run/outputs',
    contextDir: '/mock/run/context',
    statusFile: '/mock/run/status.json',
    startHash: 'start-hash',
    flow: 'impl',
  };

  const review: Review = {
    reject: {
      on: ['critical'],
      maxRetries: 2,
      fix: { agent: 'fix-agent', maxTurns: 5 },
    },
    reviewers: ['runnel:reviewer-security'],
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    mockIsStopRequested.mockReturnValue(false);
    mockLoadAccumulatedContext.mockReturnValue('');
    // Default: fresh run (pending status, no saved state)
    mockReadStatus.mockReturnValue(
      makeBaseStatus({ review_status: 'pending' }),
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  // ─────────────────────────────────────────────
  // Basic cases
  // ─────────────────────────────────────────────

  it('skips review when diff is empty and returns zero metrics', async () => {
    mockGitDiff.mockReturnValue('');

    const metrics = await runReview(review, ctx);

    expect(mockRunReviewPerspectives).not.toHaveBeenCalled();
    expect(metrics.durationMs).toBeGreaterThanOrEqual(0);
    expect(metrics.retryCount).toBe(0);
    expect(metrics.fixCount).toBe(0);
    expect(metrics.rounds).toEqual([]);
  });

  it('runs full review cycle and returns on pass with metrics in rounds[0]', async () => {
    const secResult = mockClaudeResult({
      durationMs: 1200,
      costUsd: 0.02,
      inputTokens: 120,
      outputTokens: 60,
    });
    const mergeResult = mockClaudeResult({
      durationMs: 800,
      costUsd: 0.01,
      inputTokens: 80,
      outputTokens: 40,
    });

    mockGitDiff.mockReturnValue('diff content');
    mockRunReviewPerspectives.mockResolvedValue(
      mockPerspectiveResult(
        [{ agent: 'runnel:reviewer-security', file: '/mock/log' }],
        { security: secResult },
      ),
    );
    mockRunMerge.mockReturnValue({
      logFile: '/mock/merge.log',
      result: mergeResult,
    });
    mockReadFileSync.mockReturnValue('PASS\ndetails');
    mockHandleVerdict.mockReturnValue('pass');

    const metrics = await runReview(review, ctx);

    expect(mockGitDiff).toHaveBeenCalledWith('start-hash');
    expect(mockRunReviewPerspectives).toHaveBeenCalledOnce();
    expect(mockRunMerge).toHaveBeenCalledOnce();
    expect(mockHandleVerdict).toHaveBeenCalledWith(
      'PASS\ndetails',
      expect.any(Object),
      0,
    );
    // Metrics stored in rounds[0]
    expect(metrics.rounds[0].perspectives).toEqual({ security: secResult });
    expect(metrics.rounds[0].merge).toEqual(mergeResult);
    expect(metrics.costUsd).toBeCloseTo(0.03);
    expect(metrics.retryCount).toBe(0);
    expect(metrics.fixCount).toBe(0);
  });

  it('returns on accept verdict without running fix', async () => {
    mockGitDiff.mockReturnValue('diff');
    mockRunReviewPerspectives.mockResolvedValue(mockPerspectiveResult([], {}));
    mockRunMerge.mockReturnValue({
      logFile: '/mock/merge.log',
      result: mockClaudeResult(),
    });
    mockReadFileSync.mockReturnValue('FAIL:low\ndetails');
    mockHandleVerdict.mockReturnValue('accept');

    const metrics = await runReview(review, ctx);

    expect(mockRunFixAndCommit).not.toHaveBeenCalled();
    expect(metrics.fixCount).toBe(0);
  });

  it('runs fix cycle on fix verdict, records fix in rounds[0].fix', async () => {
    const mergeResult = mockClaudeResult({ costUsd: 0.02 });
    const fixResult = mockClaudeResult({ costUsd: 0.05 });

    mockGitDiff.mockReturnValue('diff');
    mockRunReviewPerspectives.mockResolvedValue(mockPerspectiveResult([], {}));
    mockRunMerge.mockReturnValue({
      logFile: '/mock/merge.log',
      result: mergeResult,
    });
    mockReadFileSync.mockReturnValue('FAIL:critical\nfix this');
    mockGitRevParseHead.mockReturnValue('pre-fix-hash');
    mockRunFixAndCommit.mockReturnValue(fixResult);

    // First iteration: fix, second iteration: pass
    mockHandleVerdict.mockReturnValueOnce('fix').mockReturnValueOnce('pass');

    const metrics = await runReview(review, ctx);

    expect(mockRunFixAndCommit).toHaveBeenCalledOnce();
    expect(mockRunFixAndCommit).toHaveBeenCalledWith({
      cfg: expect.objectContaining({ fixAgent: 'fix-agent' }),
      ctx,
      mergeLogContent: 'FAIL:critical\nfix this',
      retry: 1,
      accumulatedContext: '',
    });

    // Second iteration uses pre-fix hash as diff base
    expect(mockGitDiff).toHaveBeenCalledTimes(2);
    expect(mockGitDiff).toHaveBeenNthCalledWith(1, 'start-hash');
    expect(mockGitDiff).toHaveBeenNthCalledWith(2, 'pre-fix-hash');

    expect(metrics.retryCount).toBe(1);
    expect(metrics.fixCount).toBe(1);
    // rounds[0] has fix result
    expect(metrics.rounds[0].fix).toEqual(fixResult);
    // costUsd = merge(0.02) + fix(0.05) + merge(0.02) = 0.09
    expect(metrics.costUsd).toBeCloseTo(0.09);
  });

  it('throws on stop request with STOP_REQUESTED code', async () => {
    mockIsStopRequested.mockReturnValue(true);

    await expect(runReview(review, ctx)).rejects.toThrow(RunnelError);
    await expect(runReview(review, ctx)).rejects.toThrow('Stop request');

    // Verify the code
    let caught: RunnelError | undefined;
    try {
      await runReview(review, ctx);
    } catch (e) {
      caught = e as RunnelError;
    }
    expect(caught?.code).toBe('STOP_REQUESTED');
  });

  it('uses startHash for first diff and preFixHash for subsequent diffs', async () => {
    mockGitDiff.mockReturnValue('diff');
    mockRunReviewPerspectives.mockResolvedValue(mockPerspectiveResult([], {}));
    mockRunMerge.mockReturnValue({
      logFile: '/mock/merge.log',
      result: mockClaudeResult(),
    });
    mockReadFileSync.mockReturnValue('FAIL:critical\nfix');
    mockGitRevParseHead.mockReturnValue('hash-after-fix');
    mockRunFixAndCommit.mockReturnValue(mockClaudeResult());

    mockHandleVerdict.mockReturnValueOnce('fix').mockReturnValueOnce('pass');

    await runReview(review, ctx);

    expect(mockGitDiff).toHaveBeenNthCalledWith(1, 'start-hash');
    expect(mockGitDiff).toHaveBeenNthCalledWith(2, 'hash-after-fix');
  });

  it('accumulates perspective results across retry cycles in separate rounds', async () => {
    const sec1 = mockClaudeResult({ costUsd: 0.01 });
    const sec2 = mockClaudeResult({ costUsd: 0.01 });
    const mergeResult = mockClaudeResult({ costUsd: 0.005 });

    mockGitDiff.mockReturnValue('diff');
    mockRunReviewPerspectives
      .mockResolvedValueOnce(
        mockPerspectiveResult(
          [{ agent: 'runnel:reviewer-security', file: '/mock/log1' }],
          { security: sec1 },
        ),
      )
      .mockResolvedValueOnce(
        mockPerspectiveResult(
          [{ agent: 'runnel:reviewer-security', file: '/mock/log2' }],
          { security: sec2 },
        ),
      );
    mockRunMerge.mockReturnValue({
      logFile: '/mock/merge.log',
      result: mergeResult,
    });
    mockReadFileSync.mockReturnValue('FAIL:critical\nfix');
    mockGitRevParseHead.mockReturnValue('hash');
    mockRunFixAndCommit.mockReturnValue(mockClaudeResult());

    mockHandleVerdict.mockReturnValueOnce('fix').mockReturnValueOnce('pass');

    const metrics = await runReview(review, ctx);

    // Round 0 has first cycle's perspectives, round 1 has second cycle's
    expect(metrics.rounds[0].perspectives).toMatchObject({ security: sec1 });
    expect(metrics.rounds[1].perspectives).toMatchObject({ security: sec2 });
  });

  // ─────────────────────────────────────────────
  // Status and phase updates during normal flow
  // ─────────────────────────────────────────────

  it('sets status=running and phase=perspectives before perspectives, phase=merge after, done at end', async () => {
    mockGitDiff.mockReturnValue('diff');
    mockRunReviewPerspectives.mockResolvedValue(
      mockPerspectiveResult(
        [{ agent: 'runnel:reviewer-security', file: '/f' }],
        {},
      ),
    );
    mockRunMerge.mockReturnValue({
      logFile: '/mock/merge.log',
      result: mockClaudeResult(),
    });
    mockReadFileSync.mockReturnValue('PASS');
    mockHandleVerdict.mockReturnValue('pass');

    await runReview(review, ctx);

    const statusCalls = mockSetReviewStatus.mock.calls.map((c) => c[1]);
    expect(statusCalls).toContain('running');
    expect(statusCalls).toContain('done');

    const phaseCalls = mockSetReviewPhase.mock.calls.map((c) => c[1]);
    expect(phaseCalls).toContain('perspectives');
    expect(phaseCalls).toContain('merge');
    expect(phaseCalls).toContain(undefined); // cleared on done
  });

  it('sets phase=fix before fix runs (phase set after incrementing retryCount)', async () => {
    mockGitDiff.mockReturnValue('diff');
    mockRunReviewPerspectives.mockResolvedValue(mockPerspectiveResult([], {}));
    mockRunMerge.mockReturnValue({
      logFile: '/mock/merge.log',
      result: mockClaudeResult(),
    });
    mockReadFileSync.mockReturnValue('FAIL:critical\nfix');
    mockGitRevParseHead.mockReturnValue('hash');
    mockRunFixAndCommit.mockReturnValue(mockClaudeResult());
    mockHandleVerdict.mockReturnValueOnce('fix').mockReturnValueOnce('pass');

    await runReview(review, ctx);

    const phaseCalls = mockSetReviewPhase.mock.calls.map((c) => c[1]);
    expect(phaseCalls).toContain('fix');
    // fix phase should appear after merge phase
    const fixIdx = phaseCalls.lastIndexOf('fix');
    const mergeIdx = phaseCalls.indexOf('merge');
    expect(fixIdx).toBeGreaterThan(mergeIdx);
  });

  it('saves review_logs after perspectives complete', async () => {
    const logs: ReviewLog[] = [
      { agent: 'runnel:reviewer-security', file: '/f' },
    ];
    mockGitDiff.mockReturnValue('diff');
    mockRunReviewPerspectives.mockResolvedValue(
      mockPerspectiveResult(logs, {}),
    );
    mockRunMerge.mockReturnValue({
      logFile: '/mock/merge.log',
      result: mockClaudeResult(),
    });
    mockReadFileSync.mockReturnValue('PASS');
    mockHandleVerdict.mockReturnValue('pass');

    await runReview(review, ctx);

    expect(mockSetReviewLogs).toHaveBeenCalledWith(ctx.statusFile, logs);
  });

  it('sets review_status=error and review_error on perspectives failure', async () => {
    const perspError = new Error('perspectives crashed');
    mockGitDiff.mockReturnValue('diff');
    mockRunReviewPerspectives.mockRejectedValue(perspError);

    await expect(runReview(review, ctx)).rejects.toThrow(
      'perspectives crashed',
    );

    expect(mockSetReviewStatus).toHaveBeenCalledWith(ctx.statusFile, 'error');
    expect(mockSetReviewError).toHaveBeenCalledWith(ctx.statusFile, {
      code: 'REVIEW_PERSPECTIVE_FAILED',
      message: 'perspectives crashed',
    });
  });

  it('clears review_error when perspectives succeeds after previous failure', async () => {
    mockGitDiff.mockReturnValue('diff');
    mockRunReviewPerspectives.mockResolvedValue(mockPerspectiveResult([], {}));
    mockRunMerge.mockReturnValue({
      logFile: '/mock/merge.log',
      result: mockClaudeResult(),
    });
    mockReadFileSync.mockReturnValue('PASS');
    mockHandleVerdict.mockReturnValue('pass');

    await runReview(review, ctx);

    // setReviewError(statusFile, undefined) called after perspectives succeeds
    expect(mockSetReviewError).toHaveBeenCalledWith(ctx.statusFile, undefined);
  });

  it('sets review_status=error and review_error on merge failure', async () => {
    const mergeError = new Error('merge failed');
    mockGitDiff.mockReturnValue('diff');
    mockRunReviewPerspectives.mockResolvedValue(mockPerspectiveResult([], {}));
    mockRunMerge.mockImplementation(() => {
      throw mergeError;
    });

    await expect(runReview(review, ctx)).rejects.toThrow('merge failed');

    expect(mockSetReviewStatus).toHaveBeenCalledWith(ctx.statusFile, 'error');
    expect(mockSetReviewError).toHaveBeenCalledWith(ctx.statusFile, {
      code: 'REVIEW_MERGE_FAILED',
      message: 'merge failed',
    });
  });

  it('sets review_status=error and review_error on fix failure', async () => {
    const fixError = new Error('fix crashed');
    mockGitDiff.mockReturnValue('diff');
    mockRunReviewPerspectives.mockResolvedValue(mockPerspectiveResult([], {}));
    mockRunMerge.mockReturnValue({
      logFile: '/mock/merge.log',
      result: mockClaudeResult(),
    });
    mockReadFileSync.mockReturnValue('FAIL:critical');
    mockHandleVerdict.mockReturnValue('fix');
    mockGitRevParseHead.mockReturnValue('pre-fix-hash');
    mockRunFixAndCommit.mockImplementation(() => {
      throw fixError;
    });

    await expect(runReview(review, ctx)).rejects.toThrow('fix crashed');

    expect(mockSetReviewStatus).toHaveBeenCalledWith(ctx.statusFile, 'error');
    expect(mockSetReviewError).toHaveBeenCalledWith(ctx.statusFile, {
      code: 'REVIEW_FIX_FAILED',
      message: 'fix crashed',
    });
  });

  it('preserves error code from RunnelError in review_error', async () => {
    const fixError = new RunnelError(
      'REVIEW_FIX_FAILED',
      'Review fix produced no changes: review-fix-1.',
    );
    mockGitDiff.mockReturnValue('diff');
    mockRunReviewPerspectives.mockResolvedValue(mockPerspectiveResult([], {}));
    mockRunMerge.mockReturnValue({
      logFile: '/mock/merge.log',
      result: mockClaudeResult(),
    });
    mockReadFileSync.mockReturnValue('FAIL:critical');
    mockHandleVerdict.mockReturnValue('fix');
    mockGitRevParseHead.mockReturnValue('pre-fix-hash');
    mockRunFixAndCommit.mockImplementation(() => {
      throw fixError;
    });

    await expect(runReview(review, ctx)).rejects.toThrow();

    const errorCall = mockSetReviewError.mock.calls.find(
      (c) => c[1] !== undefined,
    );
    expect(errorCall?.[1]).toMatchObject({
      code: 'REVIEW_FIX_FAILED',
    });
  });

  it('saves metrics at each checkpoint via setReviewMetrics', async () => {
    mockGitDiff.mockReturnValue('diff');
    mockRunReviewPerspectives.mockResolvedValue(mockPerspectiveResult([], {}));
    mockRunMerge.mockReturnValue({
      logFile: '/mock/merge.log',
      result: mockClaudeResult(),
    });
    mockReadFileSync.mockReturnValue('PASS');
    mockHandleVerdict.mockReturnValue('pass');

    await runReview(review, ctx);

    // setReviewMetrics should be called at least once (perspectives, merge, done)
    expect(mockSetReviewMetrics).toHaveBeenCalled();
  });

  // ─────────────────────────────────────────────
  // Rerun: done → skip
  // ─────────────────────────────────────────────

  it('returns cached metrics immediately when review_status is done', async () => {
    const cachedMetrics: ReviewMetrics = {
      durationMs: 5000,
      costUsd: 0.1,
      inputTokens: 500,
      outputTokens: 250,
      retryCount: 0,
      fixCount: 0,
      rounds: [{ perspectives: { security: mockClaudeResult() } }],
    };
    mockReadStatus.mockReturnValue(
      makeBaseStatus({ review_status: 'done', review_metrics: cachedMetrics }),
    );

    const metrics = await runReview(review, ctx);

    expect(mockRunReviewPerspectives).not.toHaveBeenCalled();
    expect(mockRunMerge).not.toHaveBeenCalled();
    expect(metrics).toEqual(cachedMetrics);
  });

  // ─────────────────────────────────────────────
  // Rerun: phase=perspectives → restart from perspectives
  // ─────────────────────────────────────────────

  it('restarts from perspectives when review_status is error and phase is perspectives', async () => {
    mockReadStatus.mockReturnValue(
      makeBaseStatus({
        review_status: 'error',
        review_phase: 'perspectives',
        review_error: {
          code: 'REVIEW_PERSPECTIVE_FAILED',
          message: 'prev perspectives crash',
        },
      }),
    );
    mockGitDiff.mockReturnValue('diff');
    mockRunReviewPerspectives.mockResolvedValue(mockPerspectiveResult([], {}));
    mockRunMerge.mockReturnValue({
      logFile: '/mock/merge.log',
      result: mockClaudeResult(),
    });
    mockReadFileSync.mockReturnValue('PASS');
    mockHandleVerdict.mockReturnValue('pass');

    await runReview(review, ctx);

    // Perspectives was called (not skipped)
    expect(mockRunReviewPerspectives).toHaveBeenCalledOnce();
    // Diff uses startHash (retry=0, first round)
    expect(mockGitDiff).toHaveBeenCalledWith('start-hash');
  });

  it('restarts from perspectives when review_status is running and phase is perspectives', async () => {
    mockReadStatus.mockReturnValue(
      makeBaseStatus({
        review_status: 'running',
        review_phase: 'perspectives',
      }),
    );
    mockGitDiff.mockReturnValue('diff');
    mockRunReviewPerspectives.mockResolvedValue(mockPerspectiveResult([], {}));
    mockRunMerge.mockReturnValue({
      logFile: '/mock/merge.log',
      result: mockClaudeResult(),
    });
    mockReadFileSync.mockReturnValue('PASS');
    mockHandleVerdict.mockReturnValue('pass');

    await runReview(review, ctx);

    expect(mockRunReviewPerspectives).toHaveBeenCalledOnce();
  });

  // ─────────────────────────────────────────────
  // Rerun: phase=merge → skip perspectives, resume merge
  // ─────────────────────────────────────────────

  it('skips perspectives and runs merger with saved logs when phase is merge with error', async () => {
    const savedLogs: ReviewLog[] = [
      {
        agent: 'runnel:reviewer-security',
        file: '/logs/review-security-r0.log',
      },
    ];
    const savedPerspMetrics: ReviewMetrics = {
      ...makeEmptyMetrics(),
      rounds: [
        { perspectives: { security: mockClaudeResult({ costUsd: 0.02 }) } },
      ],
    };
    mockReadStatus.mockReturnValue(
      makeBaseStatus({
        review_status: 'error',
        review_phase: 'merge',
        review_error: {
          code: 'REVIEW_MERGE_FAILED',
          message: 'merge crashed',
        },
        review_logs: savedLogs,
        review_metrics: savedPerspMetrics,
      }),
    );
    mockRunMerge.mockReturnValue({
      logFile: '/mock/merge.log',
      result: mockClaudeResult(),
    });
    mockReadFileSync.mockReturnValue('PASS');
    mockHandleVerdict.mockReturnValue('pass');

    await runReview(review, ctx);

    // Perspectives was NOT called
    expect(mockRunReviewPerspectives).not.toHaveBeenCalled();
    // Merger was called with saved logs
    expect(mockRunMerge).toHaveBeenCalledOnce();
    expect(mockRunMerge).toHaveBeenCalledWith(
      expect.objectContaining({ reviewLogs: savedLogs }),
    );
  });

  it('skips perspectives and runs merger when phase is merge without error', async () => {
    const savedLogs: ReviewLog[] = [
      {
        agent: 'runnel:reviewer-security',
        file: '/logs/review-security-r0.log',
      },
    ];
    mockReadStatus.mockReturnValue(
      makeBaseStatus({
        review_status: 'running',
        review_phase: 'merge',
        review_logs: savedLogs,
        review_metrics: makeEmptyMetrics(),
      }),
    );
    mockRunMerge.mockReturnValue({
      logFile: '/mock/merge.log',
      result: mockClaudeResult(),
    });
    mockReadFileSync.mockReturnValue('PASS');
    mockHandleVerdict.mockReturnValue('pass');

    await runReview(review, ctx);

    expect(mockRunReviewPerspectives).not.toHaveBeenCalled();
    expect(mockRunMerge).toHaveBeenCalledOnce();
  });

  it('phase=merge rerun: merge result is stored in rounds[0].merge', async () => {
    const savedLogs: ReviewLog[] = [
      {
        agent: 'runnel:reviewer-security',
        file: '/logs/review-security-r0.log',
      },
    ];
    const mergeResult = mockClaudeResult({ costUsd: 0.03 });
    const existingMetrics: ReviewMetrics = {
      ...makeEmptyMetrics(),
      rounds: [
        { perspectives: { security: mockClaudeResult({ costUsd: 0.02 }) } },
      ],
    };
    mockReadStatus.mockReturnValue(
      makeBaseStatus({
        review_status: 'running',
        review_phase: 'merge',
        review_logs: savedLogs,
        review_metrics: existingMetrics,
      }),
    );
    mockRunMerge.mockReturnValue({
      logFile: '/mock/merge.log',
      result: mergeResult,
    });
    mockReadFileSync.mockReturnValue('PASS');
    mockHandleVerdict.mockReturnValue('pass');

    const metrics = await runReview(review, ctx);

    expect(metrics.rounds[0].merge).toEqual(mergeResult);
    // Perspectives cost is preserved from existing metrics
    expect(metrics.rounds[0].perspectives).toEqual(
      existingMetrics.rounds[0].perspectives,
    );
  });

  // ─────────────────────────────────────────────
  // Rerun: phase=fix → resume fix
  // (replaces old 'merged' and 'fixing' states)
  // retryCount is already incremented before phase='fix' is set
  // ─────────────────────────────────────────────

  it('resumes fix when phase is fix and review_error is set (retryCount already incremented)', async () => {
    const mergeLogContent = 'FAIL:critical\nfix needed';
    const fixResult = mockClaudeResult({ costUsd: 0.05 });
    const existingMetrics: ReviewMetrics = {
      ...makeEmptyMetrics(),
      retryCount: 1, // already incremented before phase='fix' was set
      fixCount: 1,
      rounds: [
        {
          perspectives: { security: mockClaudeResult() },
          merge: mockClaudeResult(),
        },
      ],
    };
    mockReadStatus.mockReturnValue(
      makeBaseStatus({
        review_status: 'error',
        review_phase: 'fix',
        review_error: { code: 'REVIEW_FIX_FAILED', message: 'fix crashed' },
        review_metrics: existingMetrics,
      }),
    );
    mockReadFileSync.mockReturnValue(mergeLogContent);
    mockGitRevParseHead.mockReturnValue('pre-fix-hash');
    mockRunFixAndCommit.mockReturnValue(fixResult);
    mockGitDiff.mockReturnValue('diff after fix');
    mockRunReviewPerspectives.mockResolvedValue(mockPerspectiveResult([], {}));
    mockRunMerge.mockReturnValue({
      logFile: '/mock/merge.log',
      result: mockClaudeResult(),
    });
    mockHandleVerdict.mockReturnValueOnce('fix').mockReturnValueOnce('pass');

    await runReview(review, ctx);

    // Fix WAS called with retry=retryCount=1
    expect(mockRunFixAndCommit).toHaveBeenCalledOnce();
    expect(mockRunFixAndCommit).toHaveBeenCalledWith(
      expect.objectContaining({ mergeLogContent, retry: 1 }),
    );
    // merge log read from disk: review-merge-r0.log (mergeRound = retryCount-1 = 0)
    expect(mockReadFileSync).toHaveBeenCalledWith(
      join(ctx.logsDir, 'review-merge-r0.log'),
      'utf-8',
    );
  });

  it('resumes fix when phase is fix without error (killed before fix started)', async () => {
    const mergeLogContent = 'FAIL:critical\nfix needed';
    const fixResult = mockClaudeResult({ costUsd: 0.05 });
    const existingMetrics: ReviewMetrics = {
      ...makeEmptyMetrics(),
      retryCount: 1,
      fixCount: 1,
      rounds: [
        {
          perspectives: { security: mockClaudeResult() },
          merge: mockClaudeResult(),
        },
      ],
    };
    mockReadStatus.mockReturnValue(
      makeBaseStatus({
        review_status: 'running',
        review_phase: 'fix',
        review_metrics: existingMetrics,
      }),
    );
    mockReadFileSync.mockReturnValue(mergeLogContent);
    mockGitRevParseHead.mockReturnValue('pre-fix-hash');
    mockRunFixAndCommit.mockReturnValue(fixResult);
    mockGitDiff.mockReturnValue('diff after fix');
    mockRunReviewPerspectives.mockResolvedValue(mockPerspectiveResult([], {}));
    mockRunMerge.mockReturnValue({
      logFile: '/mock/merge.log',
      result: mockClaudeResult(),
    });
    mockHandleVerdict.mockReturnValueOnce('fix').mockReturnValueOnce('pass');

    await runReview(review, ctx);

    expect(mockRunFixAndCommit).toHaveBeenCalledOnce();
    expect(mockRunFixAndCommit).toHaveBeenCalledWith(
      expect.objectContaining({ retry: 1 }),
    );
  });

  it('phase=fix rerun: fix result stored in rounds[0].fix', async () => {
    const fixResult = mockClaudeResult({ costUsd: 0.05 });
    const existingMetrics: ReviewMetrics = {
      ...makeEmptyMetrics(),
      retryCount: 1,
      fixCount: 1,
      rounds: [
        {
          perspectives: { security: mockClaudeResult() },
          merge: mockClaudeResult(),
        },
      ],
    };
    mockReadStatus.mockReturnValue(
      makeBaseStatus({
        review_status: 'error',
        review_phase: 'fix',
        review_metrics: existingMetrics,
      }),
    );
    mockReadFileSync.mockReturnValue('FAIL:critical\nfix needed');
    mockGitRevParseHead.mockReturnValue('hash');
    mockRunFixAndCommit.mockReturnValue(fixResult);
    mockGitDiff.mockReturnValue('diff');
    mockRunReviewPerspectives.mockResolvedValue(mockPerspectiveResult([], {}));
    mockRunMerge.mockReturnValue({
      logFile: '/mock/merge.log',
      result: mockClaudeResult(),
    });
    mockHandleVerdict.mockReturnValueOnce('fix').mockReturnValueOnce('pass');

    const metrics = await runReview(review, ctx);

    expect(metrics.rounds[0].fix).toEqual(fixResult);
  });

  // ─────────────────────────────────────────────
  // Metrics: rounds structure
  // ─────────────────────────────────────────────

  it('full pass: rounds[0] contains perspectives, merge, no fix', async () => {
    const secResult = mockClaudeResult({ costUsd: 0.02 });
    const mergeResult = mockClaudeResult({ costUsd: 0.01 });

    mockGitDiff.mockReturnValue('diff');
    mockRunReviewPerspectives.mockResolvedValue(
      mockPerspectiveResult([], { security: secResult }),
    );
    mockRunMerge.mockReturnValue({
      logFile: '/mock/merge.log',
      result: mergeResult,
    });
    mockReadFileSync.mockReturnValue('PASS');
    mockHandleVerdict.mockReturnValue('pass');

    const metrics = await runReview(review, ctx);

    expect(metrics.rounds).toHaveLength(1);
    expect(metrics.rounds[0].perspectives).toEqual({ security: secResult });
    expect(metrics.rounds[0].merge).toEqual(mergeResult);
    expect(metrics.rounds[0].fix).toBeUndefined();
  });

  it('fix then pass: rounds[0] has fix, rounds[1] has next perspectives+merge', async () => {
    const sec1 = mockClaudeResult({ costUsd: 0.02 });
    const merge1 = mockClaudeResult({ costUsd: 0.01 });
    const fixResult = mockClaudeResult({ costUsd: 0.05 });
    const sec2 = mockClaudeResult({ costUsd: 0.02 });
    const merge2 = mockClaudeResult({ costUsd: 0.01 });

    mockGitDiff.mockReturnValue('diff');
    mockRunReviewPerspectives
      .mockResolvedValueOnce(mockPerspectiveResult([], { security: sec1 }))
      .mockResolvedValueOnce(mockPerspectiveResult([], { security: sec2 }));
    mockRunMerge
      .mockReturnValueOnce({ logFile: '/mock/merge.log', result: merge1 })
      .mockReturnValueOnce({ logFile: '/mock/merge.log', result: merge2 });
    mockReadFileSync.mockReturnValue('FAIL:critical\nfix');
    mockGitRevParseHead.mockReturnValue('hash');
    mockRunFixAndCommit.mockReturnValue(fixResult);
    mockHandleVerdict.mockReturnValueOnce('fix').mockReturnValueOnce('pass');

    const metrics = await runReview(review, ctx);

    expect(metrics.rounds).toHaveLength(2);
    expect(metrics.rounds[0].fix).toEqual(fixResult);
    expect(metrics.rounds[1].perspectives).toEqual({ security: sec2 });
    expect(metrics.rounds[1].merge).toEqual(merge2);
    expect(metrics.rounds[1].fix).toBeUndefined();
  });
});
