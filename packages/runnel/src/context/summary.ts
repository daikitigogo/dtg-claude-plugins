import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import summaryInstructionTemplate from '../../prompts/summary-instruction.md';
import taskContextTemplate from '../../prompts/task-context.md';

const MARKER_START = '<!-- CONTEXT_SUMMARY';
const MARKER_END = 'CONTEXT_SUMMARY -->';

/** Validate taskId to prevent path traversal. */
function sanitizeTaskId(taskId: string): string {
  if (!/^[a-zA-Z0-9_-]+$/.test(taskId)) {
    throw new Error(`Invalid taskId: ${taskId}`);
  }
  return taskId;
}

/** Extract the context summary block from subagent output (uses last end marker to handle nested examples). */
export function extractSummary(text: string): string | null {
  const startIdx = text.lastIndexOf(MARKER_START);
  if (startIdx === -1) return null;

  const endIdx = text.indexOf(MARKER_END, startIdx + MARKER_START.length);
  if (endIdx === -1) return null;

  const content = text.slice(startIdx + MARKER_START.length, endIdx).trim();
  if (!content) {
    return null;
  }
  return content;
}

/** Persist a task's context summary to disk. */
export function saveSummary(
  contextDir: string,
  taskId: string,
  summary: string,
): void {
  const safeId = sanitizeTaskId(taskId);
  const filePath = join(contextDir, `${safeId}.md`);
  writeFileSync(filePath, summary, 'utf-8');
}

/** Load and concatenate context summaries from completed tasks. */
export function loadAccumulatedContext(
  contextDir: string,
  completedTaskIds: string[],
): string {
  const sections: string[] = [];

  for (const taskId of completedTaskIds) {
    const safeId = sanitizeTaskId(taskId);
    const filePath = join(contextDir, `${safeId}.md`);
    try {
      const content = readFileSync(filePath, 'utf-8');
      sections.push(`### Task: ${taskId} (completed)\n${content}`);
    } catch {
      // Summary file does not exist — skip
    }
  }

  return sections.join('\n\n');
}

/** Replace `{{key}}` placeholders in a template string. */
function fillTemplate(template: string, vars: Record<string, string>): string {
  return Object.entries(vars).reduce(
    (result, [key, value]) => result.replaceAll(`{{${key}}}`, value),
    template,
  );
}

/** Prepend accumulated context to the original prompt. */
export function buildPromptWithContext(
  originalPrompt: string,
  accumulatedContext: string,
): string {
  if (!accumulatedContext) return originalPrompt;

  return fillTemplate(taskContextTemplate, {
    accumulatedContext,
    originalPrompt,
  });
}

/** Instruction appended to task prompts requesting a context summary. */
export const SUMMARY_INSTRUCTION = `\n${summaryInstructionTemplate}`;
