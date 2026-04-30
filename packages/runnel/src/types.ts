// --- Manifest types (derived from schemas/manifest-schema.json) ---

export type Severity = 'critical' | 'high' | 'medium' | 'low';

export interface Task {
  id: string;
  prompt: string;
  agent: string;
  maxTurns?: number;
  notify?: boolean;
  verify?: string;
}

export interface RejectFix {
  agent: string;
  maxTurns?: number;
}

export interface Reject {
  on: Severity[];
  maxRetries?: number;
  fix?: RejectFix;
}

export interface Review {
  maxTurns?: number;
  reject?: Reject;
  reviewers: string[];
}

export interface Manifest {
  flow: string;
  tasks: Task[];
  review?: Review;
  model?: string;
  notify?: string;
}

// --- Metrics types ---

/** Metrics returned from a single claude CLI invocation. */
export interface ClaudeResult {
  /** Duration in milliseconds (ms). */
  durationMs: number;
  /** Cost in US dollars (USD). */
  costUsd: number;
  /** Input token count (tokens). */
  inputTokens: number;
  /** Output token count (tokens). */
  outputTokens: number;
  /** Number of conversation turns. */
  numTurns: number;
  /** Claude session identifier — points at `~/.claude/projects/<slug>/<sessionId>.jsonl`. */
  sessionId: string;
}

/** Aggregated metrics for a single task execution. */
export interface TaskMetrics {
  /** Duration in milliseconds (ms). */
  durationMs: number;
  /** Cost in US dollars (USD). */
  costUsd: number;
  /** Input token count (tokens). */
  inputTokens: number;
  /** Output token count (tokens). */
  outputTokens: number;
  /** Number of conversation turns. */
  numTurns: number;
  /** Number of verify-fix iterations. */
  verifyFixCount: number;
  /** Per-attempt metrics in invocation order (main agent + each verify-fix). */
  attempts: ClaudeResult[];
}

/** Metrics for a single review round (perspectives + merge + optional fix). */
export interface ReviewRound {
  /** Per-reviewer metrics keyed by agent suffix. */
  perspectives: Record<string, ClaudeResult>;
  /** Merge agent result (present when merge completed). */
  merge?: ClaudeResult;
  /** Fix agent result (present when fix ran). */
  fix?: ClaudeResult;
}

/** Aggregated metrics for the review phase. */
export interface ReviewMetrics {
  /** Duration in milliseconds (ms). */
  durationMs: number;
  /** Cost in US dollars (USD). */
  costUsd: number;
  /** Input token count (tokens). */
  inputTokens: number;
  /** Output token count (tokens). */
  outputTokens: number;
  /** Number of reject-fix retry cycles. */
  retryCount: number;
  /** Number of fix invocations. */
  fixCount: number;
  /** Per-round metrics (each element = one perspectives+merge+fix cycle). */
  rounds: ReviewRound[];
}

// --- Status types ---

export type TaskStatusValue = 'pending' | 'running' | 'done' | 'error';
export type ReviewStatusValue = 'pending' | 'running' | 'done' | 'error';
export type ReviewPhaseValue = 'perspectives' | 'merge' | 'fix';

/** Structured error recorded when a review phase fails. */
export interface ReviewError {
  code: string;
  message: string;
}

export interface TaskStatusEntry {
  id: string;
  status: TaskStatusValue;
  metrics?: TaskMetrics;
}

export interface RunStatus {
  run_id: string;
  stop_requested: boolean;
  start_hash: string;
  tasks: TaskStatusEntry[];
  /** Present only when the manifest has a review section. */
  review_status?: ReviewStatusValue;
  /** Current review phase (perspectives | merge | fix). Undefined when idle or done. */
  review_phase?: ReviewPhaseValue;
  /** Structured error from the last failed review phase. Cleared on phase success. */
  review_error?: ReviewError;
  /** Perspective log files saved after perspectives phase. Reused on rerun. */
  review_logs?: ReviewLog[];
  review_metrics?: ReviewMetrics;
}

// --- Context passed through execution ---

export interface RunContext {
  runDir: string;
  logsDir: string;
  outputsDir?: string;
  contextDir?: string;
  statusFile: string;
  startHash: string;
  /** Flow type from manifest.flow (e.g. "spec", "design", "impl", "e2e"). */
  flow: string;
  model?: string;
  notify?: string;
}

// --- Review domain types (promoted from review.ts locals) ---

/** Flattened review configuration derived from Review manifest entry. */
export interface ReviewConfig {
  rejectOn: Severity[];
  maxRetries?: number;
  fixAgent?: string;
  fixMaxTurns?: number;
}

/** Parsed verdict from review merge output. */
export interface Verdict {
  pass: boolean;
  severities: string[];
}

/** Action determined by handleVerdict. */
export type VerdictAction = 'pass' | 'accept' | 'fix';

/** Log file reference with its review agent name. */
export interface ReviewLog {
  agent: string;
  file: string;
}
