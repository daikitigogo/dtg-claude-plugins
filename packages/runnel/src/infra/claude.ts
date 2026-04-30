import { spawn, spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import type { ClaudeResult } from '../types.js';
import { RunnelError, die, log } from './logger.js';

export interface RunClaudeOptions {
  agent?: string;
  model?: string;
  maxTurns?: number;
  tools?: string[];
  prompt: string;
  logFile: string;
}

/**
 * Build child env stripped of Claude Code session markers.
 *
 * When runnel is invoked from inside a Claude Code session (via the Bash tool),
 * `CLAUDECODE` / `CLAUDE_CODE_*` env vars identify that session. The nested
 * `claude -p` we spawn is an independent session and must not inherit them,
 * otherwise it may try to IPC with the parent's SSE port or inherit
 * permission/stdout assumptions.
 */
function buildChildEnv(): NodeJS.ProcessEnv {
  return Object.fromEntries(
    Object.entries(process.env).filter(
      ([key]) => key !== 'CLAUDECODE' && !key.startsWith('CLAUDE_CODE_'),
    ),
  );
}

/**
 * Build the args array shared by both sync and async variants.
 *
 * `--output-format json` produces a single-line JSON object on stdout after
 * the run completes. This is the stable public contract of the claude CLI and
 * carries all metrics runnel needs (`duration_ms`, `num_turns`,
 * `total_cost_usd`, `usage.*_tokens`, `result`, `is_error`).
 */
function buildArgs(options: RunClaudeOptions): string[] {
  const args = [
    '-p',
    '--dangerously-skip-permissions',
    '--output-format',
    'json',
  ];

  // Isolate from user-level settings (including enabledPlugins) when the
  // caller sets RUNNEL_ISOLATE_SETTINGS=1. Used by the smoke test to avoid
  // pulling installed runnel-guide skill content into the nested session
  // (would conflict with the in-repo prompt contracts under test).
  if (process.env.RUNNEL_ISOLATE_SETTINGS === '1') {
    args.push('--setting-sources', 'project');
  }

  if (options.agent) {
    args.push('--agent', options.agent);
  }

  if (options.model) {
    args.push('--model', options.model);
  }

  if (options.maxTurns != null) {
    args.push('--max-turns', String(options.maxTurns));
  }

  if (options.tools != null && options.tools.length > 0) {
    args.push('--tools', options.tools.join(','));
  }

  return args;
}

/**
 * Shape of the single-line JSON object emitted by
 * `claude --output-format json` on stdout. All fields are optional because
 * the CLI may omit them depending on exit state; runnel defaults missing
 * values rather than failing. Keep this in sync with the claude CLI contract.
 */
interface ClaudeJsonOutput {
  duration_ms?: number;
  num_turns?: number;
  result?: string;
  total_cost_usd?: number;
  is_error?: boolean;
  session_id?: string;
  usage?: {
    input_tokens?: number;
    cache_creation_input_tokens?: number;
    cache_read_input_tokens?: number;
    output_tokens?: number;
  };
}

/**
 * Parse the single-line JSON stdout from `claude --output-format json`.
 * Returns extracted metrics and result text. Throws CLAUDE_EXEC_FAILED if
 * the stdout cannot be parsed as JSON.
 */
function parseJsonOutput(raw: string): {
  metrics: ClaudeResult;
  resultText: string;
  isError: boolean;
} {
  let parsed: ClaudeJsonOutput;

  try {
    parsed = JSON.parse(raw) as ClaudeJsonOutput;
  } catch {
    const preview =
      raw.length > 200 ? `${raw.slice(0, 200)}...(truncated)` : raw;
    die('CLAUDE_EXEC_FAILED', `claude stdout is not valid JSON: ${preview}`);
  }

  const usage = parsed.usage;
  const metrics: ClaudeResult = {
    durationMs: parsed.duration_ms ?? 0,
    costUsd: parsed.total_cost_usd ?? 0,
    inputTokens:
      (usage?.input_tokens ?? 0) +
      (usage?.cache_creation_input_tokens ?? 0) +
      (usage?.cache_read_input_tokens ?? 0),
    outputTokens: usage?.output_tokens ?? 0,
    numTurns: parsed.num_turns ?? 0,
    sessionId: parsed.session_id ?? '',
  };

  return {
    metrics,
    resultText: parsed.result ?? '',
    isError: parsed.is_error === true,
  };
}

/**
 * Persist the assembled prompt as a sidecar of the log file. Written before
 * invocation so it survives any failure mode (exec failure, is_error, crash).
 */
function writePromptSidecar(logFile: string, prompt: string): void {
  writeFileSync(`${logFile}.prompt`, prompt, 'utf-8');
}

/**
 * Run claude CLI synchronously and return metrics.
 * Used by task execution, verify-fix, and merge flows.
 */
export function runClaude(options: RunClaudeOptions): ClaudeResult {
  const args = buildArgs(options);

  log(`Executing: claude ${args.join(' ')} (log: ${options.logFile})`);

  writePromptSidecar(options.logFile, options.prompt);

  const result = spawnSync('claude', args, {
    input: options.prompt,
    encoding: 'utf-8',
    stdio: ['pipe', 'pipe', 'pipe'],
    maxBuffer: 50 * 1024 * 1024,
    env: buildChildEnv(),
  });

  const raw = result.stdout ?? '';

  if (result.status !== 0) {
    const stderr = result.stderr ?? '';
    log(`claude exited with code ${result.status}: ${stderr}`);
    die(
      'CLAUDE_EXEC_FAILED',
      `claude execution failed (exit code: ${result.status})`,
    );
  }

  const { metrics, resultText, isError } = parseJsonOutput(raw);
  writeFileSync(options.logFile, resultText, 'utf-8');

  if (isError) {
    die(
      'CLAUDE_IS_ERROR',
      `claude reported is_error (details in ${options.logFile})`,
    );
  }

  return metrics;
}

/**
 * Run claude CLI asynchronously and return a Promise of metrics.
 * Used by parallel review perspective execution.
 */
export function runClaudeAsync(
  options: RunClaudeOptions,
): Promise<ClaudeResult> {
  const args = buildArgs(options);

  log(`Executing (async): claude ${args.join(' ')} (log: ${options.logFile})`);

  writePromptSidecar(options.logFile, options.prompt);

  return new Promise((resolve, reject) => {
    const proc = spawn('claude', args, {
      stdio: ['pipe', 'pipe', 'pipe'],
      env: buildChildEnv(),
    });

    let stdoutBuf = '';
    let stderrBuf = '';

    proc.stdout.on('data', (chunk: Buffer) => {
      stdoutBuf += chunk.toString();
    });

    proc.stderr.on('data', (chunk: Buffer) => {
      stderrBuf += chunk.toString();
    });

    proc.on('close', (code: number | null) => {
      if (code !== 0) {
        log(`claude exited with code ${code}: ${stderrBuf}`);
        reject(
          new RunnelError(
            'CLAUDE_EXEC_FAILED',
            `claude execution failed (exit code: ${code})`,
          ),
        );
        return;
      }

      let metrics: ClaudeResult;
      let resultText: string;
      let isError: boolean;

      try {
        ({ metrics, resultText, isError } = parseJsonOutput(stdoutBuf));
      } catch (err) {
        reject(err);
        return;
      }

      writeFileSync(options.logFile, resultText, 'utf-8');

      if (isError) {
        reject(
          new RunnelError(
            'CLAUDE_IS_ERROR',
            `claude reported is_error (details in ${options.logFile})`,
          ),
        );
        return;
      }

      resolve(metrics);
    });

    // Write prompt to stdin
    if (proc.stdin) {
      proc.stdin.write(options.prompt);
      proc.stdin.end();
    }
  });
}
