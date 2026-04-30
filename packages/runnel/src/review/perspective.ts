import { join } from 'node:path';
import { getAgentTools } from '../infra/agent-tools.js';
import { runClaudeAsync } from '../infra/claude.js';
import { wrapClaudeError } from '../infra/error-wrap.js';
import type { ClaudeResult, Review, ReviewLog, RunContext } from '../types.js';

/** Extract the suffix from a reviewer agent name. e.g. "runnel:reviewer-security" → "security" */
function agentSuffix(agent: string): string {
  const match = agent.match(/reviewer-(.+)$/);
  return match ? match[1] : agent;
}

interface ReviewerOpts {
  agent: string;
  logFile: string;
  prompt: string;
  maxTurns: number | undefined;
  model: string | undefined;
}

/** Run a single reviewer agent and re-throw generic claude errors as REVIEW_PERSPECTIVE_FAILED. */
async function runOneReviewer(opts: ReviewerOpts): Promise<ClaudeResult> {
  const { agent, logFile, prompt, maxTurns, model } = opts;
  try {
    return await runClaudeAsync({
      agent,
      model,
      maxTurns,
      tools: getAgentTools(agent),
      prompt,
      logFile,
    });
  } catch (e) {
    wrapClaudeError('REVIEW_PERSPECTIVE_FAILED', e);
  }
}

export async function runReviewPerspectives(options: {
  review: Review;
  ctx: RunContext;
  retry: number;
  diffContent: string;
}): Promise<{ logs: ReviewLog[]; results: Record<string, ClaudeResult> }> {
  const { review, ctx, retry, diffContent } = options;

  const prompt = `Review the following diff:\n\n\`\`\`diff\n${diffContent}\n\`\`\``;

  // Build all tasks upfront
  const tasks = review.reviewers.map((agent) => {
    const suffix = agentSuffix(agent);
    const logFile = join(ctx.logsDir, `review-${suffix}-r${retry}.log`);
    return { agent, suffix, logFile };
  });

  // Run all review agents concurrently
  const claudeResults = await Promise.all(
    tasks.map(({ agent, logFile }) =>
      runOneReviewer({
        agent,
        logFile,
        prompt,
        maxTurns: review.maxTurns,
        model: ctx.model,
      }),
    ),
  );

  const logs: ReviewLog[] = tasks.map(({ agent, logFile }) => ({
    agent,
    file: logFile,
  }));

  const results: Record<string, ClaudeResult> = {};
  for (let i = 0; i < tasks.length; i++) {
    results[tasks[i].suffix] = claudeResults[i];
  }

  return { logs, results };
}
