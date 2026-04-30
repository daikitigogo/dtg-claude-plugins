import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  SUMMARY_INSTRUCTION,
  buildPromptWithContext,
  extractSummary,
  loadAccumulatedContext,
  saveSummary,
} from '../context/summary.js';
import { extractVerdict } from '../context/verdict.js';
import { getAgentTools } from '../infra/agent-tools.js';
import { runClaude } from '../infra/claude.js';
import { wrapClaudeError } from '../infra/error-wrap.js';
import { gitAdd, gitCommit, gitHasStagedChanges } from '../infra/git.js';
import { die, log } from '../infra/logger.js';
import { VERIFY_MAX_RETRIES, runShellCommand } from '../infra/process.js';
import type { ClaudeResult, RunContext, Task, TaskMetrics } from '../types.js';
import { buildOutputInstruction, extractOutput } from './output.js';

/**
 * Flows whose execution model treats the agent's response body itself as the
 * primary deliverable. For these flows the runner extracts the OUTPUT marker
 * block from the response and saves it to `outputs/<taskId>.md` so that
 * review can see it as a git diff.
 *
 * Other flows (impl / e2e) write source code directly via the Write tool,
 * and `outputs/` is not part of their review diff.
 */
const RESPONSE_AS_OUTPUT_FLOWS = ['spec', 'design'];

function isResponseAsOutputFlow(ctx: RunContext): boolean {
  return ctx.outputsDir != null && RESPONSE_AS_OUTPUT_FLOWS.includes(ctx.flow);
}

/**
 * Extract the OUTPUT marker block from the agent's response and save it to
 * `outputs/<taskId>.md`. No-op for non-response-as-output flows.
 *
 * `requireMarker` controls behaviour when the OUTPUT block is absent:
 *   true  — die with TASK_OUTPUT_MISSING (normal completion path)
 *   false — silently skip (used when the agent has already emitted VERDICT
 *           PARTIAL/FAIL: the verdict is the primary signal, and a partial
 *           run may legitimately not produce a complete deliverable)
 */
function saveResponseAsOutput(
  taskId: string,
  ctx: RunContext,
  logContent: string,
  requireMarker: boolean,
): void {
  if (!isResponseAsOutputFlow(ctx)) return;

  const deliverable = extractOutput(logContent);
  if (!deliverable) {
    if (requireMarker) {
      die(
        'TASK_OUTPUT_MISSING',
        `Task "${taskId}" produced no OUTPUT marker block. Response-as-output flows (${RESPONSE_AS_OUTPUT_FLOWS.join(', ')}) require the deliverable to be wrapped in <!-- OUTPUT ... OUTPUT --> markers.`,
      );
    }
    return;
  }

  const outputFile = join(ctx.outputsDir as string, `${taskId}.md`);
  writeFileSync(outputFile, deliverable, 'utf-8');
  log(`Response saved as output: ${outputFile}`);
}

/** Accumulate a ClaudeResult into a running TaskMetrics total. */
function accumulate(acc: TaskMetrics, result: ClaudeResult): void {
  acc.durationMs += result.durationMs;
  acc.costUsd += result.costUsd;
  acc.inputTokens += result.inputTokens;
  acc.outputTokens += result.outputTokens;
  acc.numTurns += result.numTurns;
  acc.attempts.push(result);
}

/** Run claude and re-throw generic claude errors as TASK_AGENT_FAILED. */
function runClaudeForTask(opts: Parameters<typeof runClaude>[0]): ClaudeResult {
  try {
    return runClaude(opts);
  } catch (e) {
    wrapClaudeError('TASK_AGENT_FAILED', e);
  }
}

export function runTask(
  taskId: string,
  task: Task,
  ctx: RunContext,
  completedTaskIds: string[],
): TaskMetrics {
  const fullPrompt = buildTaskPrompt(task, ctx, completedTaskIds);

  const logFile = join(ctx.logsDir, `${taskId}.log`);

  const metrics: TaskMetrics = {
    durationMs: 0,
    costUsd: 0,
    inputTokens: 0,
    outputTokens: 0,
    numTurns: 0,
    verifyFixCount: 0,
    attempts: [],
  };

  const mainResult = runClaudeForTask({
    agent: task.agent,
    model: ctx.model,
    maxTurns: task.maxTurns,
    tools: task.agent != null ? getAgentTools(task.agent) : undefined,
    prompt: fullPrompt,
    logFile,
  });
  accumulate(metrics, mainResult);

  // Extract summary and check VERDICT from log
  const logContent = readFileSync(logFile, 'utf-8');

  const summary = extractSummary(logContent);
  if (summary) {
    if (ctx.contextDir) saveSummary(ctx.contextDir, taskId, summary);
    log(`Context summary saved: ${taskId}`);
  } else {
    log(`Context summary markers not found or empty: ${taskId}`);
  }

  const verdictText = extractVerdict(logContent);
  if (verdictText) {
    if (/^PARTIAL/m.test(verdictText)) {
      // Persist partial response so review can see what was produced.
      // FAIL skips this — runnel halts without committing and outputs/ stays clean.
      // Don't require an OUTPUT block: PARTIAL legitimately means "no complete
      // deliverable", so the verdict is the primary signal.
      saveResponseAsOutput(taskId, ctx, logContent, false);
      gitAdd();
      if (gitHasStagedChanges()) {
        gitCommit(`runnel: ${taskId}`);
        log(`Partial work committed: runnel: ${taskId}`);
      }
      die(
        'TASK_VERDICT_PARTIAL',
        `Task "${taskId}" produced VERDICT PARTIAL\n${verdictText}`,
      );
    }
    if (/^FAIL/m.test(verdictText)) {
      die(
        'TASK_VERDICT_FAIL',
        `Task "${taskId}" produced VERDICT FAIL\n${verdictText}`,
      );
    }
  }

  saveResponseAsOutput(taskId, ctx, logContent, true);
  gitAdd();
  if (!gitHasStagedChanges()) {
    die(
      'TASK_NO_CHANGES',
      `Task produced no changes: ${taskId}. Tasks must produce at least one committable change — a no-op run usually indicates the agent stopped early (confirmation wait, misunderstood prompt, or already-satisfied state).`,
    );
  }
  gitCommit(`runnel: ${taskId}`);
  log(`Committed: runnel: ${taskId}`);

  if (task.verify) {
    runVerifyFixLoop(task, ctx, metrics);
  }

  return metrics;
}

/**
 * Build the output instruction section of the task prompt.
 *
 * For response-as-output flows (spec / design), the agent has no Write tool —
 * its response body *is* the deliverable, and the runner saves it to
 * `outputs/<taskId>.md`. The prompt must make that contract explicit.
 *
 * For other flows (impl / e2e) the agent uses Write to create files directly,
 * and `outputsDir` is a hint for where any auxiliary documents belong.
 */
function buildOutputSection(taskId: string, ctx: RunContext): string {
  if (!ctx.outputsDir) return '';
  if (RESPONSE_AS_OUTPUT_FLOWS.includes(ctx.flow)) {
    const outputFile = join(ctx.outputsDir, `${taskId}.md`);
    return `\n\n${buildOutputInstruction(outputFile)}`;
  }
  return `\n\n## Output directory\n\nWrite any output documents (design docs, specs, etc.) to: ${ctx.outputsDir}`;
}

/** Build the full prompt for a task, including verify instruction, output dir, summary instruction, and accumulated context. */
function buildTaskPrompt(
  task: Task,
  ctx: RunContext,
  completedTaskIds: string[],
): string {
  const promptFile = join(ctx.runDir, task.prompt);
  const taskPrompt = readFileSync(promptFile, 'utf-8');
  const verifyInstruction = task.verify
    ? `\n\n## Verify command\n\nBefore finishing, ensure the following command passes:\n\`\`\`\n${task.verify}\n\`\`\``
    : '';
  const outputDirSection = buildOutputSection(task.id, ctx);
  const basePrompt = `${taskPrompt}${verifyInstruction}${outputDirSection}${SUMMARY_INSTRUCTION}`;
  const accumulatedContext = ctx.contextDir
    ? loadAccumulatedContext(ctx.contextDir, completedTaskIds)
    : '';
  return buildPromptWithContext(basePrompt, accumulatedContext);
}

/** Run the verify-fix loop: verify → fix → re-verify until pass or abort. */
function runVerifyFixLoop(
  task: Task,
  ctx: RunContext,
  metrics: TaskMetrics,
): void {
  const taskPrompt = readFileSync(join(ctx.runDir, task.prompt), 'utf-8');
  const taskId = task.id;
  const verifyCmd = task.verify;
  let lastVerifyOutput = '';

  if (!verifyCmd) return;

  for (let retry = 1; retry <= VERIFY_MAX_RETRIES; retry++) {
    const { success, output } = runShellCommand(verifyCmd);

    if (success) {
      log(`Verify passed: ${taskId}`);
      return;
    }

    log(`Verify failed (retry: ${retry}): ${taskId}`);
    log(output);

    if (output === lastVerifyOutput) {
      die(
        'VERIFY_FIX_FAILED',
        `Verify fix ineffective (same error repeated): ${taskId}`,
      );
    }
    lastVerifyOutput = output;

    if (retry >= VERIFY_MAX_RETRIES) {
      die(
        'VERIFY_FIX_FAILED',
        `Verify max retries exceeded: ${taskId} (maxRetries: ${VERIFY_MAX_RETRIES})`,
      );
    }

    // Verify-fix prompts intentionally omit SUMMARY_INSTRUCTION:
    // the fix loop corrects verify errors only and doesn't explore new
    // codebase areas worth summarizing for downstream tasks.
    const fixPrompt = `The following verify command failed after completing a task.
Fix the errors, but only if the fix is within the task's scope.

## Original task
${taskPrompt}

## Failed command
${task.verify}

## Error output
\`\`\`
${output}
\`\`\``;

    const fixLogFile = join(ctx.logsDir, `${taskId}-verify-fix-${retry}.log`);
    const fixResult = runClaudeForTask({
      agent: task.agent,
      model: ctx.model,
      maxTurns: task.maxTurns,
      tools: task.agent != null ? getAgentTools(task.agent) : undefined,
      prompt: fixPrompt,
      logFile: fixLogFile,
    });
    accumulate(metrics, fixResult);
    metrics.verifyFixCount += 1;

    gitAdd();
    if (!gitHasStagedChanges()) {
      die(
        'VERIFY_FIX_FAILED',
        `Verify fix produced no changes: ${taskId}-verify-fix-${retry}. The fix agent was invoked but made no edits while verify is still failing.`,
      );
    }
    gitCommit(`runnel: ${taskId}-verify-fix-${retry}`);
    log(`Verify fix committed: runnel: ${taskId}-verify-fix-${retry}`);
  }
}
