import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  getReviewLogs,
  getTaskStatus,
  initStatus,
  isStopRequested,
  readStatus,
  setReviewError,
  setReviewLogs,
  setReviewMetrics,
  setReviewPhase,
  setReviewStatus,
  setTaskMetrics,
  setTaskStatus,
  statusExists,
  writeStatus,
} from '../../src/status/status.js';
import type {
  ClaudeResult,
  Manifest,
  ReviewError,
  ReviewLog,
  ReviewMetrics,
  RunStatus,
  TaskMetrics,
} from '../../src/types.js';

function makeAttempt(sessionId: string): ClaudeResult {
  return {
    durationMs: 100,
    costUsd: 0.01,
    inputTokens: 50,
    outputTokens: 30,
    numTurns: 1,
    sessionId,
  };
}

describe('status', () => {
  let tmpDir: string;
  let statusFile: string;

  beforeEach(() => {
    tmpDir = join(tmpdir(), `runnel-test-status-${Date.now()}`);
    mkdirSync(tmpDir, { recursive: true });
    statusFile = join(tmpDir, 'status.json');
  });

  // sampleStatus represents a run without a review section
  const sampleStatus: RunStatus = {
    run_id: 'run-test',
    stop_requested: false,
    start_hash: 'abc123',
    tasks: [
      { id: 'task1', status: 'pending' },
      { id: 'task2', status: 'pending' },
    ],
  };

  it('writeStatus and readStatus roundtrip', () => {
    writeStatus(statusFile, sampleStatus);
    const read = readStatus(statusFile);
    expect(read).toEqual(sampleStatus);
  });

  it('statusExists returns false when file does not exist', () => {
    expect(statusExists(join(tmpDir, 'nonexistent.json'))).toBe(false);
  });

  it('statusExists returns true when file exists', () => {
    writeStatus(statusFile, sampleStatus);
    expect(statusExists(statusFile)).toBe(true);
  });

  it('initStatus creates status with pending tasks', () => {
    const manifest: Manifest = {
      flow: 'impl',
      tasks: [
        { id: 't1', prompt: 'p1.md', agent: 'a1' },
        { id: 't2', prompt: 'p2.md', agent: 'a2' },
      ],
      review: {
        reviewers: ['runnel:reviewer-quality'],
      },
    };

    const status = initStatus(statusFile, manifest, 'sha123');
    expect(status.tasks).toEqual([
      { id: 't1', status: 'pending' },
      { id: 't2', status: 'pending' },
    ]);
    expect(status.review_status).toBe('pending');
    expect(status.start_hash).toBe('sha123');
    expect(status.run_id).toMatch(/^run-\d{8}-\d{6}$/);
  });

  it('initStatus omits review_status when no review in manifest', () => {
    const manifest: Manifest = {
      flow: 'impl',
      tasks: [{ id: 't1', prompt: 'p1.md', agent: 'a1' }],
    };

    const status = initStatus(statusFile, manifest, 'sha123');
    expect(status.review_status).toBeUndefined();
  });

  it('setTaskStatus updates a task status', () => {
    writeStatus(statusFile, sampleStatus);
    setTaskStatus(statusFile, 'task1', 'running');

    const read = readStatus(statusFile);
    expect(read.tasks[0].status).toBe('running');
    expect(read.tasks[1].status).toBe('pending');
  });

  it('setTaskStatus is no-op for unknown task', () => {
    writeStatus(statusFile, sampleStatus);
    setTaskStatus(statusFile, 'unknown', 'running');

    const read = readStatus(statusFile);
    expect(read.tasks).toEqual(sampleStatus.tasks);
  });

  it('getTaskStatus returns the correct status', () => {
    writeStatus(statusFile, sampleStatus);
    expect(getTaskStatus(statusFile, 'task1')).toBe('pending');
  });

  it('getTaskStatus returns undefined for unknown task', () => {
    writeStatus(statusFile, sampleStatus);
    expect(getTaskStatus(statusFile, 'unknown')).toBeUndefined();
  });

  it('setReviewStatus updates review_status', () => {
    writeStatus(statusFile, sampleStatus);
    setReviewStatus(statusFile, 'running');

    const read = readStatus(statusFile);
    expect(read.review_status).toBe('running');
  });

  it('isStopRequested returns false by default', () => {
    writeStatus(statusFile, sampleStatus);
    expect(isStopRequested(statusFile)).toBe(false);
  });

  it('isStopRequested returns true when set', () => {
    writeStatus(statusFile, { ...sampleStatus, stop_requested: true });
    expect(isStopRequested(statusFile)).toBe(true);
  });

  // --- setTaskMetrics ---

  it('setTaskMetrics stores metrics on the correct task entry', () => {
    writeStatus(statusFile, sampleStatus);

    const metrics: TaskMetrics = {
      durationMs: 300,
      costUsd: 0.03,
      inputTokens: 150,
      outputTokens: 90,
      numTurns: 3,
      verifyFixCount: 1,
      attempts: [makeAttempt('session-a'), makeAttempt('session-b')],
    };
    setTaskMetrics(statusFile, 'task1', metrics);

    const read = readStatus(statusFile);
    expect(read.tasks[0].metrics).toEqual(metrics);
    // task2 should be unaffected
    expect(read.tasks[1].metrics).toBeUndefined();
  });

  it('setTaskMetrics is no-op for unknown task', () => {
    writeStatus(statusFile, sampleStatus);

    const metrics: TaskMetrics = {
      durationMs: 100,
      costUsd: 0.01,
      inputTokens: 50,
      outputTokens: 30,
      numTurns: 1,
      verifyFixCount: 0,
      attempts: [makeAttempt('session-x')],
    };
    setTaskMetrics(statusFile, 'nonexistent', metrics);

    const read = readStatus(statusFile);
    expect(read.tasks[0].metrics).toBeUndefined();
    expect(read.tasks[1].metrics).toBeUndefined();
  });

  it('setTaskMetrics overwrites existing metrics on re-call', () => {
    writeStatus(statusFile, sampleStatus);

    const first: TaskMetrics = {
      durationMs: 100,
      costUsd: 0.01,
      inputTokens: 50,
      outputTokens: 30,
      numTurns: 1,
      verifyFixCount: 0,
      attempts: [makeAttempt('session-first')],
    };
    const second: TaskMetrics = {
      durationMs: 200,
      costUsd: 0.02,
      inputTokens: 80,
      outputTokens: 40,
      numTurns: 2,
      verifyFixCount: 1,
      attempts: [
        makeAttempt('session-second-a'),
        makeAttempt('session-second-b'),
      ],
    };

    setTaskMetrics(statusFile, 'task1', first);
    setTaskMetrics(statusFile, 'task1', second);

    const read = readStatus(statusFile);
    expect(read.tasks[0].metrics).toEqual(second);
  });

  // --- setReviewMetrics ---

  it('setReviewMetrics stores review_metrics on status', () => {
    writeStatus(statusFile, sampleStatus);

    const metrics: ReviewMetrics = {
      durationMs: 500,
      costUsd: 0.05,
      inputTokens: 200,
      outputTokens: 120,
      retryCount: 1,
      fixCount: 2,
      rounds: [
        {
          perspectives: {
            quality: {
              durationMs: 250,
              costUsd: 0.025,
              inputTokens: 100,
              outputTokens: 60,
              numTurns: 2,
              sessionId: 'session-review',
            },
          },
        },
      ],
    };
    setReviewMetrics(statusFile, metrics);

    const read = readStatus(statusFile);
    expect(read.review_metrics).toEqual(metrics);
  });

  it('setReviewMetrics overwrites existing review_metrics', () => {
    const statusWithMetrics: RunStatus = {
      ...sampleStatus,
      review_metrics: {
        durationMs: 100,
        costUsd: 0.01,
        inputTokens: 50,
        outputTokens: 30,
        retryCount: 0,
        fixCount: 0,
        rounds: [],
      },
    };
    writeStatus(statusFile, statusWithMetrics);

    const newMetrics: ReviewMetrics = {
      durationMs: 999,
      costUsd: 0.099,
      inputTokens: 400,
      outputTokens: 200,
      retryCount: 2,
      fixCount: 3,
      rounds: [],
    };
    setReviewMetrics(statusFile, newMetrics);

    const read = readStatus(statusFile);
    expect(read.review_metrics).toEqual(newMetrics);
  });

  // --- setReviewPhase ---

  it('setReviewPhase sets review_phase field', () => {
    writeStatus(statusFile, sampleStatus);
    setReviewPhase(statusFile, 'perspectives');

    const read = readStatus(statusFile);
    expect(read.review_phase).toBe('perspectives');
  });

  it('setReviewPhase can set all valid phase values', () => {
    writeStatus(statusFile, sampleStatus);

    setReviewPhase(statusFile, 'merge');
    expect(readStatus(statusFile).review_phase).toBe('merge');

    setReviewPhase(statusFile, 'fix');
    expect(readStatus(statusFile).review_phase).toBe('fix');
  });

  it('setReviewPhase clears review_phase when called with undefined', () => {
    writeStatus(statusFile, { ...sampleStatus, review_phase: 'perspectives' });
    setReviewPhase(statusFile, undefined);

    const read = readStatus(statusFile);
    expect(read.review_phase).toBeUndefined();
  });

  it('setReviewPhase does not affect other fields', () => {
    writeStatus(statusFile, { ...sampleStatus, review_status: 'running' });
    setReviewPhase(statusFile, 'merge');

    const read = readStatus(statusFile);
    expect(read.review_status).toBe('running');
    expect(read.tasks).toEqual(sampleStatus.tasks);
  });

  // --- setReviewError ---

  it('setReviewError sets review_error as a structured object', () => {
    writeStatus(statusFile, sampleStatus);
    const error: ReviewError = {
      code: 'REVIEW_PERSPECTIVE_FAILED',
      message: 'perspectives agent crashed',
    };
    setReviewError(statusFile, error);

    const read = readStatus(statusFile);
    expect(read.review_error).toEqual(error);
  });

  it('setReviewError clears review_error when called with undefined', () => {
    const errorObj: ReviewError = { code: 'SOME_CODE', message: 'some error' };
    writeStatus(statusFile, { ...sampleStatus, review_error: errorObj });
    setReviewError(statusFile, undefined);

    const read = readStatus(statusFile);
    expect(read.review_error).toBeUndefined();
  });

  it('setReviewError does not affect other fields', () => {
    writeStatus(statusFile, { ...sampleStatus, review_status: 'running' });
    setReviewError(statusFile, {
      code: 'TEST_CODE',
      message: 'test error',
    });

    const read = readStatus(statusFile);
    expect(read.review_status).toBe('running');
    expect(read.tasks).toEqual(sampleStatus.tasks);
  });

  it('setReviewError preserves code and message exactly', () => {
    writeStatus(statusFile, sampleStatus);
    const error: ReviewError = {
      code: 'REVIEW_FIX_FAILED',
      message:
        'REVIEW_FIX_FAILED: Review fix produced no changes: review-fix-1.',
    };
    setReviewError(statusFile, error);

    const read = readStatus(statusFile);
    expect(read.review_error?.code).toBe('REVIEW_FIX_FAILED');
    expect(read.review_error?.message).toContain(
      'Review fix produced no changes',
    );
  });

  // --- setReviewLogs / getReviewLogs ---

  it('setReviewLogs saves review_logs to status', () => {
    writeStatus(statusFile, sampleStatus);

    const logs: ReviewLog[] = [
      {
        agent: 'runnel:reviewer-security',
        file: '/logs/review-security-r0.log',
      },
      {
        agent: 'runnel:reviewer-correctness',
        file: '/logs/review-correctness-r0.log',
      },
    ];
    setReviewLogs(statusFile, logs);

    const read = readStatus(statusFile);
    expect(read.review_logs).toEqual(logs);
  });

  it('getReviewLogs returns saved logs', () => {
    const logs: ReviewLog[] = [
      {
        agent: 'runnel:reviewer-security',
        file: '/logs/review-security-r0.log',
      },
    ];
    writeStatus(statusFile, { ...sampleStatus, review_logs: logs });

    const result = getReviewLogs(statusFile);
    expect(result).toEqual(logs);
  });

  it('getReviewLogs returns empty array when review_logs is not set', () => {
    writeStatus(statusFile, sampleStatus);

    const result = getReviewLogs(statusFile);
    expect(result).toEqual([]);
  });

  it('setReviewLogs overwrites existing review_logs', () => {
    const initial: ReviewLog[] = [
      {
        agent: 'runnel:reviewer-security',
        file: '/logs/review-security-r0.log',
      },
    ];
    writeStatus(statusFile, { ...sampleStatus, review_logs: initial });

    const updated: ReviewLog[] = [
      {
        agent: 'runnel:reviewer-correctness',
        file: '/logs/review-correctness-r1.log',
      },
    ];
    setReviewLogs(statusFile, updated);

    const read = readStatus(statusFile);
    expect(read.review_logs).toEqual(updated);
  });
});
