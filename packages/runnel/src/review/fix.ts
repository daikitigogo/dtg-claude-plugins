import { join } from 'node:path';
import fixTemplate from '../../prompts/fix.md';
import { getAgentTools } from '../infra/agent-tools.js';
import { runClaude } from '../infra/claude.js';
import { wrapClaudeError } from '../infra/error-wrap.js';
import { gitAdd, gitCommit, gitHasStagedChanges } from '../infra/git.js';
import { die, log } from '../infra/logger.js';
import type { ClaudeResult, ReviewConfig, RunContext } from '../types.js';
import { extractActionPlan } from './verdict.js';

/** Replace `{{key}}` placeholders in a template string. */
function fillTemplate(template: string, vars: Record<string, string>): string {
  return Object.entries(vars).reduce(
    (result, [key, value]) => result.replaceAll(`{{${key}}}`, value),
    template,
  );
}

export function buildFixPrompt(
  mergeLogContent: string,
  accumulatedContext: string,
): string {
  const actionPlan = extractActionPlan(mergeLogContent);
  if (!actionPlan) {
    // Fallback: strip verdict line and use entire merge output as-is
    return mergeLogContent.split('\n').slice(1).join('\n');
  }
  return fillTemplate(fixTemplate, {
    actionPlan,
    accumulatedContext: accumulatedContext || '(none)',
  });
}

export function runFixAndCommit(options: {
  cfg: ReviewConfig;
  ctx: RunContext;
  mergeLogContent: string;
  retry: number;
  accumulatedContext?: string;
}): ClaudeResult {
  const { cfg, ctx, mergeLogContent, retry, accumulatedContext } = options;
  const fixPrompt = buildFixPrompt(mergeLogContent, accumulatedContext ?? '');
  const fixLogFile = join(ctx.logsDir, `review-fix-${retry}.log`);

  let result: ClaudeResult;
  try {
    result = runClaude({
      agent: cfg.fixAgent,
      model: ctx.model,
      maxTurns: cfg.fixMaxTurns,
      tools: cfg.fixAgent != null ? getAgentTools(cfg.fixAgent) : undefined,
      prompt: fixPrompt,
      logFile: fixLogFile,
    });
  } catch (e) {
    wrapClaudeError('REVIEW_FIX_FAILED', e);
  }

  gitAdd();
  if (!gitHasStagedChanges()) {
    die(
      'REVIEW_FIX_FAILED',
      `Review fix produced no changes: review-fix-${retry}. The fix agent was invoked but made no edits while the review verdict still requests changes.`,
    );
  }
  gitCommit(`runnel: review-fix-${retry}`);
  log(`Fix committed: runnel: review-fix-${retry}`);

  return result;
}
