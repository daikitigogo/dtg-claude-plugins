import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { loadAccumulatedContext } from '../context/summary.js';
import { gitDiff, gitRevParseHead } from '../infra/git.js';
import { type ErrorCode, RunnelError, die, log } from '../infra/logger.js';
import {
  isStopRequested,
  readStatus,
  setReviewError,
  setReviewLogs,
  setReviewMetrics,
  setReviewPhase,
  setReviewStatus,
} from '../status/status.js';
import type {
  ClaudeResult,
  Review,
  ReviewConfig,
  ReviewError,
  ReviewLog,
  ReviewMetrics,
  ReviewRound,
  RunContext,
  RunStatus,
} from '../types.js';
import { runFixAndCommit } from './fix.js';
import { runMerge } from './merge.js';
import { runReviewPerspectives } from './perspective.js';
import { handleVerdict } from './verdict.js';

export function extractReviewConfig(review: Review): ReviewConfig {
  return {
    rejectOn: review.reject?.on ?? [],
    maxRetries: review.reject?.maxRetries,
    fixAgent: review.reject?.fix?.agent,
    fixMaxTurns: review.reject?.fix?.maxTurns,
  };
}

/** Shared context threaded through each loop iteration. */
interface ReviewLoopCtx {
  review: Review;
  cfg: ReviewConfig;
  ctx: RunContext;
  accumulatedContext: string;
  lastTaskPrompt: string;
  metrics: ReviewMetrics;
}

/** Per-iteration identifiers (retry index + computed diff). */
interface IterParams {
  retry: number;
  diffContent: string;
}

/** Add a ClaudeResult's token/cost fields into the running metrics accumulator. */
function addToMetrics(metrics: ReviewMetrics, result: ClaudeResult): void {
  metrics.costUsd += result.costUsd;
  metrics.inputTokens += result.inputTokens;
  metrics.outputTokens += result.outputTokens;
}

function buildInitialMetrics(saved: ReviewMetrics | undefined): ReviewMetrics {
  if (!saved) {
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
  return { ...saved, rounds: saved.rounds.map((r) => ({ ...r })) };
}

function getOrCreateRound(metrics: ReviewMetrics, retry: number): ReviewRound {
  if (metrics.rounds.length <= retry) {
    const round: ReviewRound = { perspectives: {} };
    metrics.rounds.push(round);
    return round;
  }
  return metrics.rounds[retry];
}

/** Extract a structured ReviewError from a thrown value. */
function toReviewError(err: unknown, defaultCode: ErrorCode): ReviewError {
  if (err instanceof RunnelError) {
    return { code: err.code, message: err.message };
  }
  return { code: defaultCode, message: (err as Error).message };
}

/** Run fix, update round and metrics. Sets review_status=error and review_error on failure. */
function execFix(
  loopCtx: ReviewLoopCtx,
  mergeLogContent: string,
  retry: number,
  round: ReviewRound,
): void {
  const { cfg, ctx, accumulatedContext, metrics } = loopCtx;
  try {
    const fixResult = runFixAndCommit({
      cfg,
      ctx,
      mergeLogContent,
      retry,
      accumulatedContext,
    });
    round.fix = fixResult;
    addToMetrics(metrics, fixResult);
  } catch (err) {
    setReviewStatus(ctx.statusFile, 'error');
    setReviewError(ctx.statusFile, toReviewError(err, 'REVIEW_FIX_FAILED'));
    throw err;
  }
}

/** Run perspectives, update round and metrics. Sets review_status=error and review_error on failure. */
async function execPerspectives(
  loopCtx: ReviewLoopCtx,
  iter: IterParams,
  round: ReviewRound,
): Promise<ReviewLog[]> {
  const { review, ctx, metrics } = loopCtx;
  try {
    const { logs, results } = await runReviewPerspectives({
      review,
      ctx,
      retry: iter.retry,
      diffContent: iter.diffContent,
    });
    for (const [label, result] of Object.entries(results)) {
      round.perspectives[label] = result;
      addToMetrics(metrics, result);
    }
    return logs;
  } catch (err) {
    setReviewStatus(ctx.statusFile, 'error');
    setReviewError(
      ctx.statusFile,
      toReviewError(err, 'REVIEW_PERSPECTIVE_FAILED'),
    );
    throw err;
  }
}

/** Run merge, update round and metrics. Sets review_status=error and review_error on failure. */
function execMerge(
  loopCtx: ReviewLoopCtx,
  reviewLogs: ReviewLog[],
  retry: number,
  round: ReviewRound,
): string {
  const { cfg, ctx, lastTaskPrompt, accumulatedContext, metrics } = loopCtx;
  try {
    const { logFile, result } = runMerge({
      reviewLogs,
      ctx,
      retry,
      taskPrompt: lastTaskPrompt,
      accumulatedContext,
      rejectOn: cfg.rejectOn,
    });
    round.merge = result;
    addToMetrics(metrics, result);
    return readFileSync(logFile, 'utf-8');
  } catch (err) {
    setReviewStatus(ctx.statusFile, 'error');
    setReviewError(ctx.statusFile, toReviewError(err, 'REVIEW_MERGE_FAILED'));
    throw err;
  }
}

/** Determine the initial retry and saved-logs state from a status snapshot. */
function detectResumeState(status: RunStatus): {
  isAtFix: boolean;
  isAtMerge: boolean;
} {
  const resumable =
    status.review_status === 'running' || status.review_status === 'error';
  return {
    isAtFix: resumable && status.review_phase === 'fix',
    isAtMerge: resumable && status.review_phase === 'merge',
  };
}

/**
 * Collect review logs for this loop iteration.
 * When savedLogs is non-null, reuses them (phase=merge rerun).
 * Otherwise runs perspectives, sets phase=merge, and saves logs/status.
 */
async function collectReviewLogs(
  loopCtx: ReviewLoopCtx,
  savedLogs: ReviewLog[] | null,
  iter: IterParams,
  round: ReviewRound,
): Promise<ReviewLog[]> {
  if (savedLogs !== null) {
    return savedLogs;
  }
  const logs = await execPerspectives(loopCtx, iter, round);
  // Perspectives succeeded: clear error, set phase=merge, save logs and metrics
  setReviewError(loopCtx.ctx.statusFile, undefined);
  setReviewPhase(loopCtx.ctx.statusFile, 'merge');
  setReviewLogs(loopCtx.ctx.statusFile, logs);
  setReviewMetrics(loopCtx.ctx.statusFile, loopCtx.metrics);
  return logs;
}

interface IterationResult {
  mergeLogContent: string;
  verdict: string;
  round: ReviewRound;
}

/**
 * One iteration of the main review loop.
 * Returns null when there is no diff and the review should be skipped.
 */
async function runOneIteration(
  loopCtx: ReviewLoopCtx,
  logsToUse: ReviewLog[] | null,
  retry: number,
  preFixHash: string,
): Promise<IterationResult | null> {
  const { ctx, cfg, metrics } = loopCtx;

  // When reusing saved logs, skip the diff check (diff was captured in prior run)
  const diffBase = retry === 0 ? ctx.startHash : preFixHash;
  const diffContent = logsToUse !== null ? '' : gitDiff(diffBase);
  if (logsToUse === null && !diffContent) {
    return null;
  }

  setReviewStatus(ctx.statusFile, 'running');

  const round = getOrCreateRound(metrics, retry);
  const iter: IterParams = { retry, diffContent: diffContent ?? '' };

  // If not reusing saved logs: set phase=perspectives, run perspectives, then set phase=merge
  // If reusing saved logs: phase is already 'merge' from the previous save
  if (logsToUse === null) {
    setReviewPhase(ctx.statusFile, 'perspectives');
  }

  const reviewLogs = await collectReviewLogs(loopCtx, logsToUse, iter, round);

  // phase is now 'merge' (set by collectReviewLogs or already was 'merge')
  const mergeLogContent = execMerge(loopCtx, reviewLogs, retry, round);
  // Merge succeeded: clear error and save metrics
  setReviewError(ctx.statusFile, undefined);
  setReviewMetrics(ctx.statusFile, metrics);

  const verdict = handleVerdict(mergeLogContent, cfg, retry);
  return { mergeLogContent, verdict, round };
}

/**
 * For phase=fix reruns: execute the deferred fix step before the main loop.
 * retryCount is already incremented (was set before phase='fix' was written).
 * Returns the updated { retry, preFixHash }.
 */
function runPreloopFix(loopCtx: ReviewLoopCtx): {
  retry: number;
  preFixHash: string;
} {
  const { cfg, ctx, metrics } = loopCtx;
  const retryCount = metrics.retryCount;
  // retryCount was incremented before phase='fix' was set, so merge round is retryCount-1
  const mergeRound = retryCount - 1;
  if (mergeRound < 0) {
    die(
      'REVIEW_MERGE_FAILED',
      'retryCount=0 with review_phase=fix is not a reachable state in a normal run — status.json may have been manually edited',
    );
  }
  const mergeLogFile = join(ctx.logsDir, `review-merge-r${mergeRound}.log`);
  const mergeLogContent = readFileSync(mergeLogFile, 'utf-8');

  const action = handleVerdict(mergeLogContent, cfg, mergeRound);
  if (action !== 'fix') {
    return { retry: retryCount, preFixHash: '' };
  }

  const fixRetry = retryCount;
  const preFixHash = gitRevParseHead();
  if (!metrics.rounds[mergeRound]) {
    metrics.rounds[mergeRound] = { perspectives: {} };
  }
  const round = metrics.rounds[mergeRound];

  setReviewStatus(ctx.statusFile, 'running');
  execFix(loopCtx, mergeLogContent, fixRetry, round);
  setReviewMetrics(ctx.statusFile, metrics);

  return { retry: fixRetry, preFixHash };
}

export async function runReview(
  review: Review,
  ctx: RunContext,
  completedTaskIds: string[] = [],
  lastTaskPrompt = '',
): Promise<ReviewMetrics> {
  const cfg = extractReviewConfig(review);
  const startTime = performance.now();

  const status = readStatus(ctx.statusFile);

  if (status.review_status === 'done' && status.review_metrics) {
    return status.review_metrics;
  }

  const metrics = buildInitialMetrics(status.review_metrics);
  const accumulatedContext = ctx.contextDir
    ? loadAccumulatedContext(ctx.contextDir, completedTaskIds)
    : '';

  const loopCtx: ReviewLoopCtx = {
    review,
    cfg,
    ctx,
    accumulatedContext,
    lastTaskPrompt,
    metrics,
  };

  let retry = metrics.retryCount;
  let preFixHash = '';

  const { isAtFix, isAtMerge } = detectResumeState(status);

  if (isAtFix) {
    ({ retry, preFixHash } = runPreloopFix(loopCtx));
  }

  const savedLogs = status.review_logs ?? [];
  let firstSavedLogs: ReviewLog[] | null = isAtMerge ? savedLogs : null;

  for (;;) {
    if (isStopRequested(ctx.statusFile)) {
      log('Stop request detected (during review)');
      die('STOP_REQUESTED', 'Stop request detected during review');
    }

    const logsToUse = firstSavedLogs;
    firstSavedLogs = null;

    const iterResult = await runOneIteration(
      loopCtx,
      logsToUse,
      retry,
      preFixHash,
    );
    if (!iterResult) {
      log('No diff, skipping review');
      metrics.durationMs = performance.now() - startTime;
      return metrics;
    }

    const { mergeLogContent, verdict, round } = iterResult;
    if (verdict !== 'fix') {
      metrics.durationMs = performance.now() - startTime;
      setReviewStatus(ctx.statusFile, 'done');
      setReviewPhase(ctx.statusFile, undefined);
      setReviewError(ctx.statusFile, undefined);
      return metrics;
    }

    retry++;
    metrics.retryCount = retry;
    metrics.fixCount++;
    log(`Starting fix (retry: ${retry})`);
    preFixHash = gitRevParseHead();

    // Save metrics with incremented counts BEFORE setting phase=fix,
    // so on rerun phase=fix implies retryCount is already correct.
    setReviewMetrics(ctx.statusFile, metrics);
    setReviewPhase(ctx.statusFile, 'fix');

    execFix(loopCtx, mergeLogContent, retry, round);
    setReviewMetrics(ctx.statusFile, metrics);
  }
}
