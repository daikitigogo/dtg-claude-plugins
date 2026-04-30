import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { gitHasUncommittedChanges, gitRevParseHead } from './infra/git.js';
import { RunnelError, RunnelStop, die, log } from './infra/logger.js';
import { notify } from './infra/notify.js';
import { loadManifest } from './manifest/loader.js';
import { runReview } from './review/runner.js';
import {
  getTaskStatus,
  initStatus,
  isStopRequested,
  readStatus,
  setReviewMetrics,
  setReviewPhase,
  setReviewStatus,
  setTaskMetrics,
  setTaskStatus,
  statusExists,
} from './status/status.js';
import { runTask } from './task/runner.js';
import type { Manifest, RunContext } from './types.js';

function executeTasks(manifest: Manifest, ctx: RunContext): string[] {
  const completedTaskIds: string[] = [];

  for (const task of manifest.tasks) {
    if (isStopRequested(ctx.statusFile)) {
      throw new RunnelStop('Stopped by request');
    }

    if (getTaskStatus(ctx.statusFile, task.id) === 'done') {
      log(`Skipping (already done): ${task.id}`);
      completedTaskIds.push(task.id);
      continue;
    }

    log(`Task started: ${task.id}`);
    setTaskStatus(ctx.statusFile, task.id, 'running');

    try {
      const metrics = runTask(task.id, task, ctx, completedTaskIds);
      setTaskMetrics(ctx.statusFile, task.id, metrics);
      setTaskStatus(ctx.statusFile, task.id, 'done');
      log(`Task completed: ${task.id}`);
      completedTaskIds.push(task.id);

      if (task.notify) {
        notify(ctx.notify, `[runnel] Task completed: ${task.id}`);
      }
    } catch (err) {
      setTaskStatus(ctx.statusFile, task.id, 'error');
      throw err;
    }
  }

  return completedTaskIds;
}

async function executeReview(
  manifest: Manifest,
  ctx: RunContext,
  completedTaskIds: string[],
): Promise<void> {
  if (!manifest.review) return;

  const status = readStatus(ctx.statusFile);
  const reviewStatus = status.review_status;

  if (reviewStatus === 'done') {
    log('Review skipped (already done)');
    return;
  }

  if (isStopRequested(ctx.statusFile)) {
    throw new RunnelStop('Stopped by request (before review)');
  }

  if (reviewStatus === 'pending' || reviewStatus === undefined) {
    log('Review phase started');
  } else {
    log(`Review phase resumed (status: ${reviewStatus})`);
  }

  // Resolve the last completed task's original prompt for merge context
  const lastTaskId = completedTaskIds[completedTaskIds.length - 1];
  const lastTask = manifest.tasks.find((t) => t.id === lastTaskId);
  const lastTaskPrompt = lastTask
    ? readFileSync(join(ctx.runDir, lastTask.prompt), 'utf-8')
    : '';

  const reviewMetrics = await runReview(
    manifest.review,
    ctx,
    completedTaskIds,
    lastTaskPrompt,
  );
  setReviewMetrics(ctx.statusFile, reviewMetrics);
  setReviewStatus(ctx.statusFile, 'done');
  setReviewPhase(ctx.statusFile, undefined);
  log('Review completed');
}

async function main(): Promise<void> {
  const runDirArg = process.argv[2];
  if (!runDirArg) {
    die('INIT_USAGE', 'Usage: runnel <run-directory>');
  }

  const runDir = resolve(runDirArg);
  const manifest = loadManifest(runDir);
  const statusFile = join(runDir, 'status.json');
  const logsDir = join(runDir, 'logs');
  mkdirSync(logsDir, { recursive: true });
  // outputs lives at `<runDir>-outputs` (sibling, not child) so that
  // worktree mode can keep `<runDir>` as a single symlink to the original
  // tree (per-run state) while letting `<runDir>-outputs` be a real
  // directory inside the worktree (so deliverables are tracked by git).
  const outputsDir = `${runDir}-outputs`;
  mkdirSync(outputsDir, { recursive: true });
  const contextDir = join(runDir, 'context');
  mkdirSync(contextDir, { recursive: true });

  const pidFile = join(runDir, 'runnel.pid');

  try {
    let startHash: string;
    if (!statusExists(statusFile)) {
      if (gitHasUncommittedChanges()) {
        die(
          'INIT_DIRTY_TREE',
          'Working tree is dirty. Commit or stash your changes before starting a run — runnel commits per-task and would otherwise bundle unrelated edits into task commits.',
        );
      }
      startHash = gitRevParseHead();
      const status = initStatus(statusFile, manifest, startHash);
      log(`New run started: ${status.run_id} (start_hash: ${startHash})`);
    } else {
      const status = readStatus(statusFile);
      startHash = status.start_hash;
      log(`Re-run: ${status.run_id} (start_hash: ${startHash})`);
    }

    const ctx: RunContext = {
      runDir,
      logsDir,
      outputsDir,
      contextDir,
      statusFile,
      startHash,
      flow: manifest.flow,
      model: manifest.model,
      notify: manifest.notify,
    };

    const completedTaskIds = executeTasks(manifest, ctx);
    await executeReview(manifest, ctx, completedTaskIds);

    const status = readStatus(statusFile);
    log('All tasks completed');
    notify(ctx.notify, `[runnel] All tasks completed: ${status.run_id}`);
  } catch (err) {
    if (err instanceof RunnelStop) {
      log(err.message);
      notify(manifest.notify, `[runnel] ${err.message}`);
      throw err;
    }
    if (err instanceof RunnelError) {
      log(`ERROR: ${err.message}`);
      notify(manifest.notify, `[runnel] ERROR: ${err.message}`);
      throw err;
    }
    notify(manifest.notify, '[runnel] Unexpected error');
    throw err;
  } finally {
    rmSync(pidFile, { force: true });
  }
}

main().catch((err) => {
  if (err instanceof RunnelStop) process.exit(0);
  if (err instanceof RunnelError) process.exit(1);
  throw err;
});
