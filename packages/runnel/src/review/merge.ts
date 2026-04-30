import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import mergeTemplate from '../../prompts/merge.md';
import { getAgentTools } from '../infra/agent-tools.js';
import { runClaude } from '../infra/claude.js';
import { wrapClaudeError } from '../infra/error-wrap.js';
import type {
  ClaudeResult,
  ReviewLog,
  RunContext,
  Severity,
} from '../types.js';

const MERGE_MAX_TURNS = 50;
const MERGE_AGENT = 'runnel:review-merger';

/** Replace `{{key}}` placeholders in a template string. */
function fillTemplate(template: string, vars: Record<string, string>): string {
  return Object.entries(vars).reduce(
    (result, [key, value]) => result.replaceAll(`{{${key}}}`, value),
    template,
  );
}

/** Build the perspective findings section from review log files. */
function buildPerspectiveFindings(reviewLogs: ReviewLog[]): string {
  return reviewLogs
    .map(({ agent, file }) => {
      const content = readFileSync(file, 'utf-8');
      return `### ${agent}\n${content}`;
    })
    .join('\n\n');
}

export function buildMergePrompt(options: {
  reviewLogs: ReviewLog[];
  taskPrompt: string;
  accumulatedContext: string;
  rejectOn: Severity[];
}): string {
  const { reviewLogs, taskPrompt, accumulatedContext, rejectOn } = options;
  return fillTemplate(mergeTemplate, {
    taskPrompt,
    accumulatedContext: accumulatedContext || '(none)',
    perspectiveFindings: buildPerspectiveFindings(reviewLogs),
    rejectOn: rejectOn.join(', '),
  });
}

export function runMerge(options: {
  reviewLogs: ReviewLog[];
  ctx: RunContext;
  retry: number;
  taskPrompt: string;
  accumulatedContext: string;
  rejectOn: Severity[];
}): { logFile: string; result: ClaudeResult } {
  const { reviewLogs, ctx, retry, taskPrompt, accumulatedContext, rejectOn } =
    options;
  const mergeLogFile = join(ctx.logsDir, `review-merge-r${retry}.log`);

  let result: ClaudeResult;
  try {
    result = runClaude({
      agent: MERGE_AGENT,
      model: ctx.model,
      maxTurns: MERGE_MAX_TURNS,
      tools: getAgentTools(MERGE_AGENT),
      prompt: buildMergePrompt({
        reviewLogs,
        taskPrompt,
        accumulatedContext,
        rejectOn,
      }),
      logFile: mergeLogFile,
    });
  } catch (e) {
    wrapClaudeError('REVIEW_MERGE_FAILED', e);
  }

  return { logFile: mergeLogFile, result };
}
