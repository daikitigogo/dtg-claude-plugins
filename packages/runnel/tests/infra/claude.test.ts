import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('node:child_process', () => ({
  spawnSync: vi.fn(),
  spawn: vi.fn(),
}));

vi.mock('node:fs', () => ({
  writeFileSync: vi.fn(),
}));

import { spawn, spawnSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { writeFileSync } from 'node:fs';
import {
  type RunClaudeOptions,
  runClaude,
  runClaudeAsync,
} from '../../src/infra/claude.js';
import { RunnelError } from '../../src/infra/logger.js';

const mockSpawnSync = vi.mocked(spawnSync);
const mockSpawn = vi.mocked(spawn);
const mockWriteFileSync = vi.mocked(writeFileSync);

beforeEach(() => {
  mockSpawnSync.mockReset();
  mockSpawn.mockReset();
  mockWriteFileSync.mockReset();
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

function baseOptions(): RunClaudeOptions {
  return {
    prompt: 'do something',
    logFile: '/tmp/test.log',
  };
}

/**
 * Build a minimal valid claude `--output-format json` single-line JSON fixture.
 * Reflects the stable public contract of the `json` output format.
 */
function makeClaudeJson(
  overrides: Partial<{
    duration_ms: number;
    num_turns: number;
    result: string;
    total_cost_usd: number;
    input_tokens: number;
    cache_creation_input_tokens: number;
    cache_read_input_tokens: number;
    output_tokens: number;
    is_error: boolean;
    session_id: string;
  }> = {},
): string {
  return JSON.stringify({
    duration_ms: overrides.duration_ms ?? 2478,
    num_turns: overrides.num_turns ?? 1,
    result: overrides.result ?? 'actual text output here',
    total_cost_usd: overrides.total_cost_usd ?? 0.133,
    is_error: overrides.is_error ?? false,
    session_id: overrides.session_id ?? 'session-fixture',
    usage: {
      input_tokens: overrides.input_tokens ?? 2,
      output_tokens: overrides.output_tokens ?? 19,
      cache_creation_input_tokens:
        overrides.cache_creation_input_tokens ?? 21285,
      cache_read_input_tokens: overrides.cache_read_input_tokens ?? 0,
    },
  });
}

describe('runClaude', () => {
  it('spawns claude with -p and --dangerously-skip-permissions', () => {
    mockSpawnSync.mockReturnValue({
      status: 0,
      stdout: makeClaudeJson(),
      stderr: '',
      pid: 1,
      output: [],
      signal: null,
    });

    runClaude(baseOptions());

    expect(mockSpawnSync).toHaveBeenCalledOnce();
    const [cmd, args] = mockSpawnSync.mock.calls[0];
    expect(cmd).toBe('claude');
    expect(args).toContain('-p');
    expect(args).toContain('--dangerously-skip-permissions');
  });

  it('omits --setting-sources when RUNNEL_ISOLATE_SETTINGS is unset', () => {
    vi.stubEnv('RUNNEL_ISOLATE_SETTINGS', '');
    mockSpawnSync.mockReturnValue({
      status: 0,
      stdout: makeClaudeJson(),
      stderr: '',
      pid: 1,
      output: [],
      signal: null,
    });

    runClaude(baseOptions());
    const args = mockSpawnSync.mock.calls[0][1] as string[];
    expect(args).not.toContain('--setting-sources');
  });

  it('passes --setting-sources project when RUNNEL_ISOLATE_SETTINGS=1', () => {
    vi.stubEnv('RUNNEL_ISOLATE_SETTINGS', '1');
    mockSpawnSync.mockReturnValue({
      status: 0,
      stdout: makeClaudeJson(),
      stderr: '',
      pid: 1,
      output: [],
      signal: null,
    });

    runClaude(baseOptions());
    const args = mockSpawnSync.mock.calls[0][1] as string[];
    const idx = args.indexOf('--setting-sources');
    expect(idx).toBeGreaterThan(-1);
    expect(args[idx + 1]).toBe('project');
  });

  it('uses --output-format json (not stream-json, no --include-partial-messages, no --verbose)', () => {
    mockSpawnSync.mockReturnValue({
      status: 0,
      stdout: makeClaudeJson(),
      stderr: '',
      pid: 1,
      output: [],
      signal: null,
    });

    runClaude(baseOptions());

    const args = mockSpawnSync.mock.calls[0][1] as string[];
    const idx = args.indexOf('--output-format');
    expect(idx).toBeGreaterThan(-1);
    expect(args[idx + 1]).toBe('json');
    expect(args).not.toContain('stream-json');
    expect(args).not.toContain('--include-partial-messages');
    expect(args).not.toContain('--verbose');
  });

  it('writes result text to logFile', () => {
    mockSpawnSync.mockReturnValue({
      status: 0,
      stdout: makeClaudeJson({ result: 'actual text output here' }),
      stderr: '',
      pid: 1,
      output: [],
      signal: null,
    });

    runClaude(baseOptions());

    expect(mockWriteFileSync).toHaveBeenCalledWith(
      '/tmp/test.log',
      'actual text output here',
      'utf-8',
    );
  });

  it('returns ClaudeResult with parsed metrics (input tokens include cache)', () => {
    mockSpawnSync.mockReturnValue({
      status: 0,
      stdout: makeClaudeJson({
        duration_ms: 3000,
        num_turns: 2,
        total_cost_usd: 0.25,
        input_tokens: 100,
        output_tokens: 50,
      }),
      stderr: '',
      pid: 1,
      output: [],
      signal: null,
    });

    const result = runClaude(baseOptions());

    // inputTokens = input_tokens(100) + cache_creation(21285) + cache_read(0)
    expect(result).toEqual({
      durationMs: 3000,
      costUsd: 0.25,
      inputTokens: 21385,
      outputTokens: 50,
      numTurns: 2,
      sessionId: 'session-fixture',
    });
  });

  it('throws CLAUDE_EXEC_FAILED when stdout is malformed JSON', () => {
    mockSpawnSync.mockReturnValue({
      status: 0,
      stdout: 'not valid json at all',
      stderr: '',
      pid: 1,
      output: [],
      signal: null,
    });

    expect(() => runClaude(baseOptions())).toThrow(RunnelError);
    expect(() => runClaude(baseOptions())).toThrow('CLAUDE_EXEC_FAILED');
  });

  it('does not write *.skills.json sidecar', () => {
    mockSpawnSync.mockReturnValue({
      status: 0,
      stdout: makeClaudeJson(),
      stderr: '',
      pid: 1,
      output: [],
      signal: null,
    });

    runClaude(baseOptions());

    const sidecarCall = mockWriteFileSync.mock.calls.find((c) =>
      String(c[0]).endsWith('.skills.json'),
    );
    expect(sidecarCall).toBeUndefined();
  });

  it('includes --agent flag when agent is specified', () => {
    mockSpawnSync.mockReturnValue({
      status: 0,
      stdout: makeClaudeJson(),
      stderr: '',
      pid: 1,
      output: [],
      signal: null,
    });

    runClaude({ ...baseOptions(), agent: 'runnel:reviewer' });

    const args = mockSpawnSync.mock.calls[0][1] as string[];
    const agentIdx = args.indexOf('--agent');
    expect(agentIdx).toBeGreaterThan(-1);
    expect(args[agentIdx + 1]).toBe('runnel:reviewer');
  });

  it('does not include --add-dir', () => {
    mockSpawnSync.mockReturnValue({
      status: 0,
      stdout: makeClaudeJson(),
      stderr: '',
      pid: 1,
      output: [],
      signal: null,
    });

    runClaude(baseOptions());

    const args = mockSpawnSync.mock.calls[0][1] as string[];
    expect(args).not.toContain('--add-dir');
  });

  it('includes --max-turns when maxTurns is specified', () => {
    mockSpawnSync.mockReturnValue({
      status: 0,
      stdout: makeClaudeJson(),
      stderr: '',
      pid: 1,
      output: [],
      signal: null,
    });

    runClaude({ ...baseOptions(), maxTurns: 10 });

    const args = mockSpawnSync.mock.calls[0][1] as string[];
    const idx = args.indexOf('--max-turns');
    expect(idx).toBeGreaterThan(-1);
    expect(args[idx + 1]).toBe('10');
  });

  it('throws RunnelError when claude exits with non-zero status', () => {
    mockSpawnSync.mockReturnValue({
      status: 1,
      stdout: '',
      stderr: 'error msg',
      pid: 1,
      output: [],
      signal: null,
    });

    expect(() => runClaude(baseOptions())).toThrow(RunnelError);
  });

  it('includes --model flag when model is specified', () => {
    mockSpawnSync.mockReturnValue({
      status: 0,
      stdout: makeClaudeJson(),
      stderr: '',
      pid: 1,
      output: [],
      signal: null,
    });

    runClaude({ ...baseOptions(), model: 'opus' });

    const args = mockSpawnSync.mock.calls[0][1] as string[];
    const idx = args.indexOf('--model');
    expect(idx).toBeGreaterThan(-1);
    expect(args[idx + 1]).toBe('opus');
  });

  it('does not include --model when model is undefined', () => {
    mockSpawnSync.mockReturnValue({
      status: 0,
      stdout: makeClaudeJson(),
      stderr: '',
      pid: 1,
      output: [],
      signal: null,
    });

    runClaude(baseOptions());

    const args = mockSpawnSync.mock.calls[0][1] as string[];
    expect(args).not.toContain('--model');
  });

  it('includes --tools with comma-separated values when tools is provided', () => {
    mockSpawnSync.mockReturnValue({
      status: 0,
      stdout: makeClaudeJson(),
      stderr: '',
      pid: 1,
      output: [],
      signal: null,
    });

    runClaude({ ...baseOptions(), tools: ['Read', 'Grep', 'Glob', 'Bash'] });

    const args = mockSpawnSync.mock.calls[0][1] as string[];
    const idx = args.indexOf('--tools');
    expect(idx).toBeGreaterThan(-1);
    expect(args[idx + 1]).toBe('Read,Grep,Glob,Bash');
  });

  it('does not include --tools when tools is undefined', () => {
    mockSpawnSync.mockReturnValue({
      status: 0,
      stdout: makeClaudeJson(),
      stderr: '',
      pid: 1,
      output: [],
      signal: null,
    });

    runClaude(baseOptions());

    const args = mockSpawnSync.mock.calls[0][1] as string[];
    expect(args).not.toContain('--tools');
  });

  it('does not include --tools when tools is an empty array', () => {
    mockSpawnSync.mockReturnValue({
      status: 0,
      stdout: makeClaudeJson(),
      stderr: '',
      pid: 1,
      output: [],
      signal: null,
    });

    runClaude({ ...baseOptions(), tools: [] });

    const args = mockSpawnSync.mock.calls[0][1] as string[];
    expect(args).not.toContain('--tools');
  });

  it('throws RunnelError when is_error is true', () => {
    mockSpawnSync.mockReturnValue({
      status: 0,
      stdout: makeClaudeJson({ is_error: true, result: 'model not found' }),
      stderr: '',
      pid: 1,
      output: [],
      signal: null,
    });

    expect(() => runClaude(baseOptions())).toThrow('is_error');
  });

  it('strips Claude Code session env vars from child env', () => {
    const original = {
      CLAUDECODE: process.env.CLAUDECODE,
      CLAUDE_CODE_SSE_PORT: process.env.CLAUDE_CODE_SSE_PORT,
      CLAUDE_CODE_ENTRYPOINT: process.env.CLAUDE_CODE_ENTRYPOINT,
      PATH: process.env.PATH,
    };
    process.env.CLAUDECODE = '1';
    process.env.CLAUDE_CODE_SSE_PORT = '12345';
    process.env.CLAUDE_CODE_ENTRYPOINT = 'cli';
    process.env.PATH = '/usr/bin:/bin';

    try {
      mockSpawnSync.mockReturnValue({
        status: 0,
        stdout: makeClaudeJson(),
        stderr: '',
        pid: 1,
        output: [],
        signal: null,
      });

      runClaude(baseOptions());

      const opts = mockSpawnSync.mock.calls[0][2] as {
        env?: NodeJS.ProcessEnv;
      };
      expect(opts.env).toBeDefined();
      expect(opts.env?.CLAUDECODE).toBeUndefined();
      expect(opts.env?.CLAUDE_CODE_SSE_PORT).toBeUndefined();
      expect(opts.env?.CLAUDE_CODE_ENTRYPOINT).toBeUndefined();
      expect(opts.env?.PATH).toBe('/usr/bin:/bin');
    } finally {
      for (const [k, v] of Object.entries(original)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
  });

  it('writes log file before throwing on is_error', () => {
    mockSpawnSync.mockReturnValue({
      status: 0,
      stdout: makeClaudeJson({
        is_error: true,
        result: 'error details here',
      }),
      stderr: '',
      pid: 1,
      output: [],
      signal: null,
    });

    expect(() => runClaude(baseOptions())).toThrow(RunnelError);
    expect(mockWriteFileSync).toHaveBeenCalledWith(
      '/tmp/test.log',
      'error details here',
      'utf-8',
    );
  });

  it('writes prompt sidecar to {logFile}.prompt with the assembled prompt', () => {
    mockSpawnSync.mockReturnValue({
      status: 0,
      stdout: makeClaudeJson(),
      stderr: '',
      pid: 1,
      output: [],
      signal: null,
    });

    runClaude({ ...baseOptions(), prompt: 'assembled prompt body' });

    expect(mockWriteFileSync).toHaveBeenCalledWith(
      '/tmp/test.log.prompt',
      'assembled prompt body',
      'utf-8',
    );
  });

  it('writes prompt sidecar before spawning claude (so it survives exec failure)', () => {
    const callOrder: string[] = [];
    mockWriteFileSync.mockImplementation((path: unknown) => {
      if (String(path).endsWith('.prompt')) callOrder.push('writePrompt');
    });
    mockSpawnSync.mockImplementation(() => {
      callOrder.push('spawnSync');
      return {
        status: 0,
        stdout: makeClaudeJson(),
        stderr: '',
        pid: 1,
        output: [],
        signal: null,
      };
    });

    runClaude(baseOptions());

    expect(callOrder).toEqual(['writePrompt', 'spawnSync']);
  });

  it('writes prompt sidecar even when claude exits non-zero', () => {
    mockSpawnSync.mockReturnValue({
      status: 1,
      stdout: '',
      stderr: 'boom',
      pid: 1,
      output: [],
      signal: null,
    });

    expect(() =>
      runClaude({ ...baseOptions(), prompt: 'attempted prompt' }),
    ).toThrow(RunnelError);
    expect(mockWriteFileSync).toHaveBeenCalledWith(
      '/tmp/test.log.prompt',
      'attempted prompt',
      'utf-8',
    );
  });
});

// ---------------------------------------------------------------------------
// Helper: create a fake ChildProcess-like EventEmitter for spawn mocking
// ---------------------------------------------------------------------------

function makeFakeProcess(
  stdout: string,
  exitCode: number,
): ReturnType<typeof spawn> {
  const proc = new EventEmitter() as ReturnType<typeof spawn>;
  const stdoutEmitter = new EventEmitter();
  const stderrEmitter = new EventEmitter();
  (proc as unknown as Record<string, unknown>).stdout = stdoutEmitter;
  (proc as unknown as Record<string, unknown>).stderr = stderrEmitter;

  // Emit data and close asynchronously so listeners are registered first
  setImmediate(() => {
    stdoutEmitter.emit('data', Buffer.from(stdout));
    proc.emit('close', exitCode);
  });

  return proc;
}

describe('runClaudeAsync', () => {
  it('resolves with parsed ClaudeResult on success (input tokens include cache)', async () => {
    const json = makeClaudeJson({
      duration_ms: 1500,
      num_turns: 3,
      total_cost_usd: 0.05,
      input_tokens: 200,
      output_tokens: 80,
    });
    mockSpawn.mockReturnValue(makeFakeProcess(json, 0));

    const result = await runClaudeAsync(baseOptions());

    // inputTokens = input_tokens(200) + cache_creation(21285) + cache_read(0)
    expect(result).toEqual({
      durationMs: 1500,
      costUsd: 0.05,
      inputTokens: 21485,
      outputTokens: 80,
      numTurns: 3,
      sessionId: 'session-fixture',
    });
  });

  it('writes result text to logFile', async () => {
    const json = makeClaudeJson({ result: 'async text output' });
    mockSpawn.mockReturnValue(makeFakeProcess(json, 0));

    await runClaudeAsync(baseOptions());

    expect(mockWriteFileSync).toHaveBeenCalledWith(
      '/tmp/test.log',
      'async text output',
      'utf-8',
    );
  });

  it('uses --output-format json (not stream-json, no --include-partial-messages, no --verbose)', async () => {
    mockSpawn.mockReturnValue(makeFakeProcess(makeClaudeJson(), 0));

    await runClaudeAsync(baseOptions());

    const args = mockSpawn.mock.calls[0][1] as string[];
    const idx = args.indexOf('--output-format');
    expect(idx).toBeGreaterThan(-1);
    expect(args[idx + 1]).toBe('json');
    expect(args).not.toContain('stream-json');
    expect(args).not.toContain('--include-partial-messages');
    expect(args).not.toContain('--verbose');
  });

  it('rejects with RunnelError on non-zero exit code', async () => {
    mockSpawn.mockReturnValue(makeFakeProcess('', 1));

    await expect(runClaudeAsync(baseOptions())).rejects.toThrow(RunnelError);
  });

  it('rejects with CLAUDE_EXEC_FAILED when stdout is malformed JSON', async () => {
    mockSpawn.mockReturnValue(makeFakeProcess('not json at all', 0));

    await expect(runClaudeAsync(baseOptions())).rejects.toThrow(
      'CLAUDE_EXEC_FAILED',
    );
  });

  it('does not write *.skills.json sidecar', async () => {
    mockSpawn.mockReturnValue(makeFakeProcess(makeClaudeJson(), 0));

    await runClaudeAsync(baseOptions());

    const sidecarCall = mockWriteFileSync.mock.calls.find((c) =>
      String(c[0]).endsWith('.skills.json'),
    );
    expect(sidecarCall).toBeUndefined();
  });

  it('includes --agent flag when agent is specified', async () => {
    mockSpawn.mockReturnValue(makeFakeProcess(makeClaudeJson(), 0));

    await runClaudeAsync({ ...baseOptions(), agent: 'runnel:reviewer' });

    const args = mockSpawn.mock.calls[0][1] as string[];
    const agentIdx = args.indexOf('--agent');
    expect(agentIdx).toBeGreaterThan(-1);
    expect(args[agentIdx + 1]).toBe('runnel:reviewer');
  });

  it('includes --max-turns when maxTurns is specified', async () => {
    mockSpawn.mockReturnValue(makeFakeProcess(makeClaudeJson(), 0));

    await runClaudeAsync({ ...baseOptions(), maxTurns: 5 });

    const args = mockSpawn.mock.calls[0][1] as string[];
    const idx = args.indexOf('--max-turns');
    expect(idx).toBeGreaterThan(-1);
    expect(args[idx + 1]).toBe('5');
  });

  it('rejects with RunnelError when is_error is true', async () => {
    mockSpawn.mockReturnValue(
      makeFakeProcess(
        makeClaudeJson({ is_error: true, result: 'model not found' }),
        0,
      ),
    );

    await expect(runClaudeAsync(baseOptions())).rejects.toThrow('is_error');
  });

  it('strips Claude Code session env vars from child env', async () => {
    const original = {
      CLAUDECODE: process.env.CLAUDECODE,
      CLAUDE_CODE_SSE_PORT: process.env.CLAUDE_CODE_SSE_PORT,
      CLAUDE_CODE_ENTRYPOINT: process.env.CLAUDE_CODE_ENTRYPOINT,
      PATH: process.env.PATH,
    };
    process.env.CLAUDECODE = '1';
    process.env.CLAUDE_CODE_SSE_PORT = '12345';
    process.env.CLAUDE_CODE_ENTRYPOINT = 'cli';
    process.env.PATH = '/usr/bin:/bin';

    try {
      mockSpawn.mockReturnValue(makeFakeProcess(makeClaudeJson(), 0));

      await runClaudeAsync(baseOptions());

      const opts = mockSpawn.mock.calls[0][2] as {
        env?: NodeJS.ProcessEnv;
      };
      expect(opts.env).toBeDefined();
      expect(opts.env?.CLAUDECODE).toBeUndefined();
      expect(opts.env?.CLAUDE_CODE_SSE_PORT).toBeUndefined();
      expect(opts.env?.CLAUDE_CODE_ENTRYPOINT).toBeUndefined();
      expect(opts.env?.PATH).toBe('/usr/bin:/bin');
    } finally {
      for (const [k, v] of Object.entries(original)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
  });

  it('includes --tools with comma-separated values when tools is provided', async () => {
    mockSpawn.mockReturnValue(makeFakeProcess(makeClaudeJson(), 0));

    await runClaudeAsync({
      ...baseOptions(),
      tools: ['Read', 'Grep', 'Glob', 'Bash'],
    });

    const args = mockSpawn.mock.calls[0][1] as string[];
    const idx = args.indexOf('--tools');
    expect(idx).toBeGreaterThan(-1);
    expect(args[idx + 1]).toBe('Read,Grep,Glob,Bash');
  });

  it('does not include --tools when tools is undefined', async () => {
    mockSpawn.mockReturnValue(makeFakeProcess(makeClaudeJson(), 0));

    await runClaudeAsync(baseOptions());

    const args = mockSpawn.mock.calls[0][1] as string[];
    expect(args).not.toContain('--tools');
  });

  it('does not include --tools when tools is an empty array', async () => {
    mockSpawn.mockReturnValue(makeFakeProcess(makeClaudeJson(), 0));

    await runClaudeAsync({ ...baseOptions(), tools: [] });

    const args = mockSpawn.mock.calls[0][1] as string[];
    expect(args).not.toContain('--tools');
  });

  it('writes prompt sidecar to {logFile}.prompt with the assembled prompt', async () => {
    mockSpawn.mockReturnValue(makeFakeProcess(makeClaudeJson(), 0));

    await runClaudeAsync({
      ...baseOptions(),
      prompt: 'assembled async prompt',
    });

    expect(mockWriteFileSync).toHaveBeenCalledWith(
      '/tmp/test.log.prompt',
      'assembled async prompt',
      'utf-8',
    );
  });

  it('writes prompt sidecar before spawning claude (so it survives exec failure)', async () => {
    const callOrder: string[] = [];
    mockWriteFileSync.mockImplementation((path: unknown) => {
      if (String(path).endsWith('.prompt')) callOrder.push('writePrompt');
    });
    mockSpawn.mockImplementation(() => {
      callOrder.push('spawn');
      return makeFakeProcess(makeClaudeJson(), 0);
    });

    await runClaudeAsync(baseOptions());

    expect(callOrder).toEqual(['writePrompt', 'spawn']);
  });

  it('writes prompt sidecar even when claude exits non-zero', async () => {
    mockSpawn.mockReturnValue(makeFakeProcess('', 1));

    await expect(
      runClaudeAsync({ ...baseOptions(), prompt: 'attempted async prompt' }),
    ).rejects.toThrow(RunnelError);
    expect(mockWriteFileSync).toHaveBeenCalledWith(
      '/tmp/test.log.prompt',
      'attempted async prompt',
      'utf-8',
    );
  });
});
