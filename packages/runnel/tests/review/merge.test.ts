import { mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ClaudeResult, ReviewLog, RunContext } from '../../src/types.js';

vi.mock('../../src/infra/claude.js', () => ({
  runClaude: vi.fn(),
}));

import { runClaude } from '../../src/infra/claude.js';
import { RunnelError } from '../../src/infra/logger.js';
import { buildMergePrompt, runMerge } from '../../src/review/merge.js';

// Ensure RunnelError is referenced so the import is not stripped
void (RunnelError as unknown);

const mockRunClaude = vi.mocked(runClaude);

function mockClaudeResult(overrides?: Partial<ClaudeResult>): ClaudeResult {
  return {
    durationMs: 1000,
    costUsd: 0.01,
    inputTokens: 100,
    outputTokens: 50,
    numTurns: 1,
    sessionId: 'session-fixture',
    ...overrides,
  };
}

const defaultMergeOptions = {
  taskPrompt: 'Write unit tests for the auth module',
  accumulatedContext: 'Previous task explored src/auth/',
  rejectOn: ['critical', 'high'] as const,
};

describe('buildMergePrompt', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = join(tmpdir(), `runnel-test-merge-${Date.now()}`);
    mkdirSync(tmpDir, { recursive: true });
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('builds prompt with all review log contents', () => {
    writeFileSync(join(tmpDir, 'security.log'), 'Security findings here');
    writeFileSync(join(tmpDir, 'quality.log'), 'Quality findings here');

    const reviewLogs: ReviewLog[] = [
      { agent: 'security', file: join(tmpDir, 'security.log') },
      { agent: 'quality', file: join(tmpDir, 'quality.log') },
    ];

    const prompt = buildMergePrompt({ reviewLogs, ...defaultMergeOptions });

    expect(prompt).toContain('### security');
    expect(prompt).toContain('Security findings here');
    expect(prompt).toContain('### quality');
    expect(prompt).toContain('Quality findings here');
  });

  it('includes task prompt and accumulated context', () => {
    writeFileSync(join(tmpDir, 'r.log'), 'content');

    const reviewLogs: ReviewLog[] = [
      { agent: 'test', file: join(tmpDir, 'r.log') },
    ];

    const prompt = buildMergePrompt({ reviewLogs, ...defaultMergeOptions });

    expect(prompt).toContain('Write unit tests for the auth module');
    expect(prompt).toContain('Previous task explored src/auth/');
  });

  it('includes reject criteria', () => {
    writeFileSync(join(tmpDir, 'r.log'), 'content');

    const reviewLogs: ReviewLog[] = [
      { agent: 'test', file: join(tmpDir, 'r.log') },
    ];

    const prompt = buildMergePrompt({ reviewLogs, ...defaultMergeOptions });

    expect(prompt).toContain('critical, high');
  });

  it('uses (none) when accumulated context is empty', () => {
    writeFileSync(join(tmpDir, 'r.log'), 'content');

    const prompt = buildMergePrompt({
      reviewLogs: [{ agent: 'test', file: join(tmpDir, 'r.log') }],
      taskPrompt: 'task',
      accumulatedContext: '',
      rejectOn: ['critical'],
    });

    expect(prompt).toContain('(none)');
  });
});

describe('runMerge', () => {
  let tmpDir: string;
  let ctx: RunContext;

  beforeEach(() => {
    tmpDir = join(tmpdir(), `runnel-test-merge-run-${Date.now()}`);
    const logsDir = join(tmpDir, 'logs');
    mkdirSync(logsDir, { recursive: true });

    ctx = {
      runDir: tmpDir,
      logsDir,
      statusFile: join(tmpDir, 'status.json'),

      startHash: 'abc123',
      flow: 'impl',
    };

    vi.clearAllMocks();
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('invokes Claude with merge prompt and returns logFile and result', () => {
    writeFileSync(join(tmpDir, 'r.log'), 'review content');
    const claudeResult = mockClaudeResult({ durationMs: 2000, costUsd: 0.05 });
    mockRunClaude.mockReturnValue(claudeResult);

    const reviewLogs: ReviewLog[] = [
      { agent: 'test', file: join(tmpDir, 'r.log') },
    ];

    const result = runMerge({
      reviewLogs,
      ctx,
      retry: 0,
      ...defaultMergeOptions,
    });

    expect(result.logFile).toBe(join(ctx.logsDir, 'review-merge-r0.log'));
    expect(result.result).toEqual(claudeResult);
    expect(mockRunClaude).toHaveBeenCalledOnce();
    expect(mockRunClaude).toHaveBeenCalledWith(
      expect.objectContaining({
        agent: 'runnel:review-merger',
        maxTurns: 50,
        prompt: expect.stringContaining('review content'),
        logFile: join(ctx.logsDir, 'review-merge-r0.log'),
      }),
    );
  });

  it('uses retry number in log file name', () => {
    writeFileSync(join(tmpDir, 'r.log'), 'content');
    mockRunClaude.mockReturnValue(mockClaudeResult());

    const result = runMerge({
      reviewLogs: [{ agent: 'test', file: join(tmpDir, 'r.log') }],
      ctx,
      retry: 2,
      ...defaultMergeOptions,
    });

    expect(result.logFile).toContain('r2.log');
  });

  it('returns the ClaudeResult from the runClaude call', () => {
    writeFileSync(join(tmpDir, 'r.log'), 'content');
    const expected = mockClaudeResult({
      inputTokens: 500,
      outputTokens: 200,
      numTurns: 3,
    });
    mockRunClaude.mockReturnValue(expected);

    const result = runMerge({
      reviewLogs: [{ agent: 'test', file: join(tmpDir, 'r.log') }],
      ctx,
      retry: 0,
      ...defaultMergeOptions,
    });

    expect(result.result).toEqual(expected);
  });
});
