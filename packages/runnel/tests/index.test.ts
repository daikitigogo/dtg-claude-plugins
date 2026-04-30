import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';

// We test the main logic indirectly by testing the task loop and review resume behavior.
// Since index.ts has process.exit calls, we test the core orchestration functions
// by simulating what main() does with status management.

import {
  getTaskStatus,
  initStatus,
  readStatus,
  setReviewMetrics,
  setTaskMetrics,
  statusExists,
  writeStatus,
} from '../src/status/status.js';
import type {
  ClaudeResult,
  Manifest,
  ReviewMetrics,
  RunStatus,
  TaskMetrics,
} from '../src/types.js';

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

describe('main resume logic', () => {
  let tmpDir: string;
  let runDir: string;
  let statusFile: string;

  beforeEach(() => {
    tmpDir = join(
      tmpdir(),
      `runnel-test-main-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    );
    runDir = join(tmpDir, 'run');
    const logsDir = join(runDir, 'logs');
    mkdirSync(logsDir, { recursive: true });
    statusFile = join(runDir, 'status.json');
  });

  it('resume: skip completed tasks', () => {
    // Pre-existing status.json with task1 done, task2 pending (no review)
    const status: RunStatus = {
      run_id: 'run-resume',
      stop_requested: false,
      start_hash: 'abc123',
      tasks: [
        { id: 'task1', status: 'done' },
        { id: 'task2', status: 'pending' },
      ],
    };
    writeStatus(statusFile, status);

    const manifest: Manifest = {
      flow: 'impl',
      tasks: [
        { id: 'task1', prompt: 'task1.md', agent: 'a1' },
        { id: 'task2', prompt: 'task2.md', agent: 'a2' },
      ],
    };

    // Simulate main's task loop logic
    const tasksToRun: string[] = [];
    for (const task of manifest.tasks) {
      const currentStatus = getTaskStatus(statusFile, task.id);
      if (currentStatus === 'done') {
        continue;
      }
      tasksToRun.push(task.id);
    }

    expect(tasksToRun).toEqual(['task2']);
  });

  it('resume: skip review when review_status=done', () => {
    const status: RunStatus = {
      run_id: 'run-review-done',
      stop_requested: false,
      start_hash: 'abc123',
      tasks: [
        { id: 'task1', status: 'done' },
        { id: 'task2', status: 'done' },
      ],
      review_status: 'done',
    };
    writeStatus(statusFile, status);

    const current = readStatus(statusFile);
    expect(current.review_status).toBe('done');
    // In main(), this means review is skipped
  });

  it('task metrics are persisted to status.json after task completion', () => {
    // Simulate what executeTasks does: run a task, then persist metrics
    const manifest: Manifest = {
      flow: 'impl',
      tasks: [{ id: 'task1', prompt: 'task1.md', agent: 'a1' }],
    };
    initStatus(statusFile, manifest, 'abc123');

    // Simulate runTask returning metrics, then setTaskMetrics being called
    const metrics: TaskMetrics = {
      durationMs: 350,
      costUsd: 0.035,
      inputTokens: 175,
      outputTokens: 100,
      numTurns: 3,
      verifyFixCount: 1,
      attempts: [
        makeAttempt('session-task1-main'),
        makeAttempt('session-task1-fix'),
      ],
    };
    setTaskMetrics(statusFile, 'task1', metrics);

    const read = readStatus(statusFile);
    expect(read.tasks[0].metrics).toEqual(metrics);
  });

  it('fresh run: status.json is created with pending tasks', () => {
    expect(statusExists(statusFile)).toBe(false);

    const manifest: Manifest = {
      flow: 'impl',
      tasks: [
        { id: 'task1', prompt: 'task1.md', agent: 'a1' },
        { id: 'task2', prompt: 'task2.md', agent: 'a2' },
      ],
      review: {
        reviewers: ['runnel:reviewer-security'],
      },
    };

    const status = initStatus(statusFile, manifest, 'abc123');

    expect(statusExists(statusFile)).toBe(true);
    expect(status.tasks[0].status).toBe('pending');
    expect(status.tasks[1].status).toBe('pending');
    expect(status.review_status).toBe('pending');
  });

  it('review metrics are persisted to status.json after review completion', () => {
    const manifest: Manifest = {
      flow: 'impl',
      tasks: [{ id: 'task1', prompt: 'task1.md', agent: 'a1' }],
      review: {
        reviewers: ['runnel:reviewer-security'],
      },
    };
    initStatus(statusFile, manifest, 'abc123');

    // Simulate executeReview calling setReviewMetrics after runReview returns
    const reviewMetrics: ReviewMetrics = {
      durationMs: 4500,
      costUsd: 0.12,
      inputTokens: 600,
      outputTokens: 300,
      retryCount: 1,
      fixCount: 1,
      rounds: [
        {
          perspectives: {
            security: {
              durationMs: 1200,
              costUsd: 0.02,
              inputTokens: 120,
              outputTokens: 60,
              numTurns: 2,
              sessionId: 'session-review-security',
            },
          },
        },
      ],
    };
    setReviewMetrics(statusFile, reviewMetrics);

    const read = readStatus(statusFile);
    expect(read.review_metrics).toEqual(reviewMetrics);
    expect(read.review_metrics?.retryCount).toBe(1);
    expect(read.review_metrics?.fixCount).toBe(1);
    expect(
      read.review_metrics?.rounds[0].perspectives.security.costUsd,
    ).toBeCloseTo(0.02);
  });
});
