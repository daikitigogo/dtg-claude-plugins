/**
 * Canonical list of runnel error codes. Every `die()` call and every
 * `RunnelError` construction must use one of these codes so that a typo
 * (e.g. 'REVIEW_FIX_FAILD') becomes a compile error rather than a silent
 * runtime mismatch.
 *
 * Keep the list grouped by phase for readability:
 *   CLAUDE_*  — raised by infra/claude.ts, re-wrapped by phase callers
 *   INIT_*    — raised during CLI startup / manifest load
 *   REVIEW_*  — raised during the review loop
 *   STOP_*    — raised when a stop request is detected
 *   TASK_*    — raised during task execution
 *   VERIFY_*  — raised during the verify-fix loop
 */
export type ErrorCode =
  | 'CLAUDE_EXEC_FAILED'
  | 'CLAUDE_IS_ERROR'
  | 'INIT_DIRTY_TREE'
  | 'INIT_MANIFEST_INVALID'
  | 'INIT_MANIFEST_NOT_FOUND'
  | 'INIT_USAGE'
  | 'REVIEW_FIX_FAILED'
  | 'REVIEW_MAX_RETRIES'
  | 'REVIEW_MERGE_FAILED'
  | 'REVIEW_NO_FIX_CONFIG'
  | 'REVIEW_PERSPECTIVE_FAILED'
  | 'STOP_REQUESTED'
  | 'TASK_AGENT_FAILED'
  | 'TASK_NO_CHANGES'
  | 'TASK_OUTPUT_MISSING'
  | 'TASK_VERDICT_FAIL'
  | 'TASK_VERDICT_PARTIAL'
  | 'VERIFY_FIX_FAILED';

export class RunnelError extends Error {
  constructor(
    public code: ErrorCode,
    message: string,
  ) {
    super(`${code}: ${message}`);
    this.name = 'RunnelError';
  }
}

export class RunnelStop extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RunnelStop';
  }
}

export function log(...args: string[]): void {
  const timestamp = new Date().toISOString().replace('T', ' ').replace('Z', '');
  console.log(`[${timestamp}]`, ...args);
}

export function die(code: ErrorCode, message: string): never {
  log(`ERROR [${code}] ${message}`);
  throw new RunnelError(code, message);
}
