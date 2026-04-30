import { existsSync } from 'node:fs';
import { atomicWrite, readJsonFile } from '../infra/fs.js';
import type {
  Manifest,
  ReviewError,
  ReviewLog,
  ReviewMetrics,
  ReviewPhaseValue,
  ReviewStatusValue,
  RunStatus,
  TaskMetrics,
  TaskStatusValue,
} from '../types.js';

export function readStatus(statusFile: string): RunStatus {
  return readJsonFile<RunStatus>(statusFile);
}

export function writeStatus(statusFile: string, status: RunStatus): void {
  atomicWrite(statusFile, JSON.stringify(status, null, 2));
}

export function initStatus(
  statusFile: string,
  manifest: Manifest,
  startHash: string,
): RunStatus {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const runId = `run-${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;

  const status: RunStatus = {
    run_id: runId,
    stop_requested: false,
    start_hash: startHash,
    tasks: manifest.tasks.map((t) => ({ id: t.id, status: 'pending' })),
    ...(manifest.review ? { review_status: 'pending' } : {}),
  };

  writeStatus(statusFile, status);
  return status;
}

export function statusExists(statusFile: string): boolean {
  return existsSync(statusFile);
}

export function setTaskStatus(
  statusFile: string,
  taskId: string,
  newStatus: TaskStatusValue,
): void {
  const status = readStatus(statusFile);
  const task = status.tasks.find((t) => t.id === taskId);
  if (task) {
    task.status = newStatus;
    writeStatus(statusFile, status);
  }
}

export function getTaskStatus(
  statusFile: string,
  taskId: string,
): TaskStatusValue | undefined {
  const status = readStatus(statusFile);
  return status.tasks.find((t) => t.id === taskId)?.status;
}

export function setReviewStatus(
  statusFile: string,
  newStatus: ReviewStatusValue,
): void {
  const status = readStatus(statusFile);
  status.review_status = newStatus;
  writeStatus(statusFile, status);
}

export function isStopRequested(statusFile: string): boolean {
  const status = readStatus(statusFile);
  return status.stop_requested;
}

export function setTaskMetrics(
  statusFile: string,
  taskId: string,
  metrics: TaskMetrics,
): void {
  const status = readStatus(statusFile);
  const task = status.tasks.find((t) => t.id === taskId);
  if (task) {
    task.metrics = metrics;
    writeStatus(statusFile, status);
  }
}

export function setReviewMetrics(
  statusFile: string,
  metrics: ReviewMetrics,
): void {
  const status = readStatus(statusFile);
  status.review_metrics = metrics;
  writeStatus(statusFile, status);
}

/**
 * Set or clear the review_phase field.
 * Pass undefined to clear (on overall completion).
 */
export function setReviewPhase(
  statusFile: string,
  phase: ReviewPhaseValue | undefined,
): void {
  const status = readStatus(statusFile);
  status.review_phase = phase;
  writeStatus(statusFile, status);
}

/**
 * Set or clear the review_error field.
 * Pass undefined to clear (on phase success or overall completion).
 */
export function setReviewError(
  statusFile: string,
  error: ReviewError | undefined,
): void {
  const status = readStatus(statusFile);
  status.review_error = error;
  writeStatus(statusFile, status);
}

/**
 * Save perspective log file references for reuse on rerun.
 */
export function setReviewLogs(statusFile: string, logs: ReviewLog[]): void {
  const status = readStatus(statusFile);
  status.review_logs = logs;
  writeStatus(statusFile, status);
}

/**
 * Retrieve saved perspective log references (reused on rerun when review_phase === 'merge' or 'fix').
 */
export function getReviewLogs(statusFile: string): ReviewLog[] {
  const status = readStatus(statusFile);
  return status.review_logs ?? [];
}
