import { type ErrorCode, RunnelError, die } from './logger.js';

/** Claude-level error codes that should be re-wrapped as phase-scoped errors. */
const CLAUDE_CODES: ReadonlySet<ErrorCode> = new Set<ErrorCode>([
  'CLAUDE_EXEC_FAILED',
  'CLAUDE_IS_ERROR',
]);

/**
 * Re-wrap a caught Claude-level error as a phase-scoped RunnelError.
 *
 * If `e` is a RunnelError with a CLAUDE_* code, strip the code prefix from its
 * message (the RunnelError constructor prepends `"${code}: "` to the message,
 * so re-wrapping without stripping produces a double-prefix like
 * `"PHASE_FAILED: CLAUDE_EXEC_FAILED: …"`) and throw a new RunnelError with
 * `phaseCode` instead. Any other error is re-thrown as-is.
 *
 * @param phaseCode - The phase-scoped error code to use (e.g. 'REVIEW_FIX_FAILED').
 * @param e - The caught value.
 */
export function wrapClaudeError(phaseCode: ErrorCode, e: unknown): never {
  if (e instanceof RunnelError && CLAUDE_CODES.has(e.code)) {
    const inner = e.message.startsWith(`${e.code}: `)
      ? e.message.slice(e.code.length + 2)
      : e.message;
    die(phaseCode, inner);
  }
  throw e;
}
