import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ClaudeResult, RunContext, Task } from '../../src/types.js';

/** Default ClaudeResult stub returned by mocked runClaude. */
const DEFAULT_CLAUDE_RESULT: ClaudeResult = {
  durationMs: 100,
  costUsd: 0.01,
  inputTokens: 50,
  outputTokens: 30,
  numTurns: 1,
  sessionId: 'session-main',
};

// Mock infra modules
vi.mock('../../src/infra/claude.js', () => ({
  runClaude: vi.fn(),
}));

vi.mock('../../src/infra/git.js', () => ({
  gitAdd: vi.fn(),
  gitHasStagedChanges: vi.fn(),
  gitCommit: vi.fn(),
}));

vi.mock('../../src/infra/process.js', () => ({
  VERIFY_MAX_RETRIES: 3,
  runShellCommand: vi.fn(),
}));

import { runClaude } from '../../src/infra/claude.js';
import { gitAdd, gitCommit, gitHasStagedChanges } from '../../src/infra/git.js';
import { RunnelError } from '../../src/infra/logger.js';
import { runShellCommand } from '../../src/infra/process.js';
import { runTask } from '../../src/task/runner.js';

const mockRunClaude = vi.mocked(runClaude);
const mockGitAdd = vi.mocked(gitAdd);
const mockGitHasStagedChanges = vi.mocked(gitHasStagedChanges);
const mockGitCommit = vi.mocked(gitCommit);
const mockRunShellCommand = vi.mocked(runShellCommand);

describe('runTask', () => {
  let tmpDir: string;
  let ctx: RunContext;

  beforeEach(() => {
    tmpDir = join(
      tmpdir(),
      `runnel-test-task-runner-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    );
    const runDir = join(tmpDir, 'run');
    const logsDir = join(runDir, 'logs');
    const outputsDir = join(runDir, 'outputs');
    const contextDir = join(runDir, 'context');
    mkdirSync(logsDir, { recursive: true });
    mkdirSync(outputsDir, { recursive: true });
    mkdirSync(contextDir, { recursive: true });

    ctx = {
      runDir,
      logsDir,
      outputsDir,
      contextDir,
      statusFile: join(runDir, 'status.json'),
      startHash: 'abc123',
      flow: 'impl',
    };

    writeFileSync(join(runDir, 'task.md'), 'task prompt content');
    vi.clearAllMocks();
    // Default: runClaude returns a valid ClaudeResult and writes log file
    mockRunClaude.mockImplementation((opts) => {
      writeFileSync(opts.logFile, 'default output', 'utf-8');
      return DEFAULT_CLAUDE_RESULT;
    });
    // Default: tasks always produce staged changes. Tests that verify the
    // no-changes=error branch override this explicitly.
    mockGitHasStagedChanges.mockReturnValue(true);
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('reads prompt file and invokes Claude with correct options', () => {
    const task: Task = {
      id: 't1',
      prompt: 'task.md',
      agent: 'test-agent',
      maxTurns: 10,
    };
    runTask('t1', task, ctx, []);

    expect(mockRunClaude).toHaveBeenCalledOnce();
    expect(mockRunClaude).toHaveBeenCalledWith({
      agent: 'test-agent',
      maxTurns: 10,
      prompt: expect.stringContaining('task prompt content'),
      logFile: join(ctx.logsDir, 't1.log'),
    });
  });

  it('appends output directory instruction to prompt', () => {
    const task: Task = {
      id: 't1',
      prompt: 'task.md',
      agent: 'test-agent',
    };
    runTask('t1', task, ctx, []);

    const calledPrompt = mockRunClaude.mock.calls[0][0].prompt as string;
    expect(calledPrompt).toContain('task prompt content');
    expect(calledPrompt).toContain('## Output directory');
    expect(calledPrompt).toContain(ctx.outputsDir);
  });

  it('stages and commits changes when there are staged changes', () => {
    mockGitHasStagedChanges.mockReturnValue(true);

    const task: Task = { id: 't1', prompt: 'task.md', agent: 'test-agent' };
    runTask('t1', task, ctx, []);

    expect(mockGitAdd).toHaveBeenCalledOnce();
    expect(mockGitHasStagedChanges).toHaveBeenCalledOnce();
    expect(mockGitCommit).toHaveBeenCalledWith('runnel: t1');
  });

  it('throws RunnelError when task produces no staged changes', () => {
    mockGitHasStagedChanges.mockReturnValue(false);

    const task: Task = { id: 't1', prompt: 'task.md', agent: 'test-agent' };

    expect(() => runTask('t1', task, ctx, [])).toThrow(RunnelError);
    expect(mockGitAdd).toHaveBeenCalledOnce();
    expect(mockGitCommit).not.toHaveBeenCalled();
  });

  it('throws ENOENT when prompt file is missing', () => {
    const task: Task = {
      id: 't1',
      prompt: 'nonexistent.md',
      agent: 'test-agent',
    };

    expect(() => runTask('t1', task, ctx, [])).toThrow('ENOENT');
  });

  // --- Verify loop tests ---

  it('skips verify loop when task has no verify command', () => {
    const task: Task = { id: 't1', prompt: 'task.md', agent: 'test-agent' };
    runTask('t1', task, ctx, []);

    expect(mockRunShellCommand).not.toHaveBeenCalled();
    expect(mockRunClaude).toHaveBeenCalledOnce();
  });

  it('runs verify and passes on first try', () => {
    mockRunShellCommand.mockReturnValue({ success: true, output: '' });

    const task: Task = {
      id: 't1',
      prompt: 'task.md',
      agent: 'test-agent',
      verify: 'npm test',
    };
    runTask('t1', task, ctx, []);

    expect(mockRunShellCommand).toHaveBeenCalledOnce();
    expect(mockRunShellCommand).toHaveBeenCalledWith('npm test');
    // Only the initial Claude call, no fix calls
    expect(mockRunClaude).toHaveBeenCalledOnce();
  });

  it('retries verify on failure: invokes Claude fix and re-verifies', () => {
    mockRunShellCommand
      .mockReturnValueOnce({ success: false, output: 'error output' })
      .mockReturnValueOnce({ success: true, output: '' });

    const task: Task = {
      id: 't1',
      prompt: 'task.md',
      agent: 'test-agent',
      verify: 'npm test',
    };
    runTask('t1', task, ctx, []);

    // Initial Claude + 1 fix Claude
    expect(mockRunClaude).toHaveBeenCalledTimes(2);

    // Fix Claude call should have fix prompt with task context and correct log file
    const fixCall = mockRunClaude.mock.calls[1][0];
    expect(fixCall.prompt).toContain('Original task');
    expect(fixCall.prompt).toContain('task prompt content');
    expect(fixCall.prompt).toContain('npm test');
    expect(fixCall.prompt).toContain('error output');
    expect(fixCall.logFile).toBe(join(ctx.logsDir, 't1-verify-fix-1.log'));

    // Verify called twice (fail + pass)
    expect(mockRunShellCommand).toHaveBeenCalledTimes(2);
  });

  it('commits fix changes after verify fix Claude invocation', () => {
    // Both the initial task and the verify-fix produce staged changes.
    mockRunShellCommand
      .mockReturnValueOnce({ success: false, output: 'fail' })
      .mockReturnValueOnce({ success: true, output: '' });

    const task: Task = {
      id: 't1',
      prompt: 'task.md',
      agent: 'test-agent',
      verify: 'npm test',
    };
    runTask('t1', task, ctx, []);

    // gitAdd called twice: initial + after fix
    expect(mockGitAdd).toHaveBeenCalledTimes(2);
    // Both commits: initial task + fix
    expect(mockGitCommit).toHaveBeenCalledTimes(2);
    expect(mockGitCommit).toHaveBeenNthCalledWith(1, 'runnel: t1');
    expect(mockGitCommit).toHaveBeenNthCalledWith(2, 'runnel: t1-verify-fix-1');
  });

  it('throws when verify max retries exceeded', () => {
    // Each retry returns a different error to avoid same-error early abort
    mockRunShellCommand
      .mockReturnValueOnce({ success: false, output: 'error 1' })
      .mockReturnValueOnce({ success: false, output: 'error 2' })
      .mockReturnValueOnce({ success: false, output: 'error 3' });

    const task: Task = {
      id: 't1',
      prompt: 'task.md',
      agent: 'test-agent',
      verify: 'npm test',
    };

    expect(() => runTask('t1', task, ctx, [])).toThrow('max retries');

    expect(mockRunClaude).toHaveBeenCalledTimes(3);
    expect(mockRunShellCommand).toHaveBeenCalledTimes(3);
  });

  it('aborts early when verify fix produces the same error', () => {
    mockRunShellCommand
      .mockReturnValueOnce({ success: false, output: 'same error' })
      .mockReturnValueOnce({ success: false, output: 'same error' });

    const task: Task = {
      id: 't1',
      prompt: 'task.md',
      agent: 'test-agent',
      verify: 'npm test',
    };

    expect(() => runTask('t1', task, ctx, [])).toThrow('same error repeated');

    // Only 1 fix call (abort on 2nd verify, before 2nd fix)
    expect(mockRunClaude).toHaveBeenCalledTimes(2);
    expect(mockRunShellCommand).toHaveBeenCalledTimes(2);
  });

  it('preserves task agent in fix Claude calls', () => {
    mockGitHasStagedChanges.mockReturnValue(true);
    mockRunShellCommand
      .mockReturnValueOnce({ success: false, output: 'err' })
      .mockReturnValueOnce({ success: true, output: '' });

    const task: Task = {
      id: 't1',
      prompt: 'task.md',
      agent: 'my-agent',
      maxTurns: 5,
      verify: 'npm test',
    };
    runTask('t1', task, ctx, []);

    expect(mockRunClaude).toHaveBeenCalledTimes(2);
    const fixCall = mockRunClaude.mock.calls[1][0];
    expect(fixCall.agent).toBe('my-agent');
    expect(fixCall.maxTurns).toBe(5);
  });

  // --- TaskMetrics return value tests ---

  it('returns TaskMetrics with verifyFixCount=0 when no verify command', () => {
    const task: Task = { id: 't1', prompt: 'task.md', agent: 'test-agent' };
    const metrics = runTask('t1', task, ctx, []);

    expect(metrics).toEqual({
      durationMs: DEFAULT_CLAUDE_RESULT.durationMs,
      costUsd: DEFAULT_CLAUDE_RESULT.costUsd,
      inputTokens: DEFAULT_CLAUDE_RESULT.inputTokens,
      outputTokens: DEFAULT_CLAUDE_RESULT.outputTokens,
      numTurns: DEFAULT_CLAUDE_RESULT.numTurns,
      verifyFixCount: 0,
      attempts: [DEFAULT_CLAUDE_RESULT],
    });
  });

  it('returns TaskMetrics with verifyFixCount=0 when verify passes immediately', () => {
    mockRunShellCommand.mockReturnValue({ success: true, output: '' });

    const task: Task = {
      id: 't1',
      prompt: 'task.md',
      agent: 'test-agent',
      verify: 'npm test',
    };
    const metrics = runTask('t1', task, ctx, []);

    expect(metrics.verifyFixCount).toBe(0);
    expect(metrics.durationMs).toBe(DEFAULT_CLAUDE_RESULT.durationMs);
    expect(metrics.costUsd).toBe(DEFAULT_CLAUDE_RESULT.costUsd);
  });

  it('accumulates metrics across main + fix calls and counts verifyFixCount', () => {
    const mainResult: ClaudeResult = {
      durationMs: 200,
      costUsd: 0.02,
      inputTokens: 100,
      outputTokens: 60,
      numTurns: 2,
      sessionId: 'session-main',
    };
    const fixResult: ClaudeResult = {
      durationMs: 150,
      costUsd: 0.015,
      inputTokens: 80,
      outputTokens: 40,
      numTurns: 1,
      sessionId: 'session-fix',
    };
    mockRunClaude
      .mockImplementationOnce((opts) => {
        writeFileSync(opts.logFile, 'main output', 'utf-8');
        return mainResult;
      })
      .mockImplementationOnce((opts) => {
        writeFileSync(opts.logFile, 'fix output', 'utf-8');
        return fixResult;
      });
    mockRunShellCommand
      .mockReturnValueOnce({ success: false, output: 'fail' })
      .mockReturnValueOnce({ success: true, output: '' });

    const task: Task = {
      id: 't1',
      prompt: 'task.md',
      agent: 'test-agent',
      verify: 'npm test',
    };
    const metrics = runTask('t1', task, ctx, []);

    expect(metrics.verifyFixCount).toBe(1);
    expect(metrics.durationMs).toBe(
      mainResult.durationMs + fixResult.durationMs,
    );
    expect(metrics.costUsd).toBeCloseTo(mainResult.costUsd + fixResult.costUsd);
    expect(metrics.inputTokens).toBe(
      mainResult.inputTokens + fixResult.inputTokens,
    );
    expect(metrics.outputTokens).toBe(
      mainResult.outputTokens + fixResult.outputTokens,
    );
    expect(metrics.numTurns).toBe(mainResult.numTurns + fixResult.numTurns);
    expect(metrics.attempts).toEqual([mainResult, fixResult]);
  });

  it('accumulates metrics across two fix iterations', () => {
    const r1: ClaudeResult = {
      durationMs: 100,
      costUsd: 0.01,
      inputTokens: 50,
      outputTokens: 30,
      numTurns: 1,
      sessionId: 'session-1',
    };
    const r2: ClaudeResult = {
      durationMs: 120,
      costUsd: 0.012,
      inputTokens: 60,
      outputTokens: 35,
      numTurns: 1,
      sessionId: 'session-2',
    };
    const r3: ClaudeResult = {
      durationMs: 90,
      costUsd: 0.009,
      inputTokens: 45,
      outputTokens: 25,
      numTurns: 1,
      sessionId: 'session-3',
    };

    mockRunClaude
      .mockImplementationOnce((opts) => {
        writeFileSync(opts.logFile, 'output', 'utf-8');
        return r1;
      })
      .mockImplementationOnce((opts) => {
        writeFileSync(opts.logFile, 'output', 'utf-8');
        return r2;
      })
      .mockImplementationOnce((opts) => {
        writeFileSync(opts.logFile, 'output', 'utf-8');
        return r3;
      });
    mockRunShellCommand
      .mockReturnValueOnce({ success: false, output: 'fail1' })
      .mockReturnValueOnce({ success: false, output: 'fail2' })
      .mockReturnValueOnce({ success: true, output: '' });

    const task: Task = {
      id: 't1',
      prompt: 'task.md',
      agent: 'test-agent',
      verify: 'npm test',
    };
    const metrics = runTask('t1', task, ctx, []);

    expect(metrics.verifyFixCount).toBe(2);
    expect(metrics.durationMs).toBe(
      r1.durationMs + r2.durationMs + r3.durationMs,
    );
    expect(metrics.inputTokens).toBe(
      r1.inputTokens + r2.inputTokens + r3.inputTokens,
    );
    expect(metrics.attempts).toEqual([r1, r2, r3]);
  });

  // --- Context summary tests ---

  it('appends summary instruction to prompt', () => {
    const task: Task = { id: 't1', prompt: 'task.md', agent: 'test-agent' };
    runTask('t1', task, ctx, []);

    const calledPrompt = mockRunClaude.mock.calls[0][0].prompt as string;
    expect(calledPrompt).toContain('## Context Summary (Required)');
    expect(calledPrompt).toContain('CONTEXT_SUMMARY');
  });

  it('extracts summary from log file and saves to context dir', () => {
    mockRunClaude.mockImplementation((opts) => {
      writeFileSync(
        opts.logFile,
        'Some output\n\n<!-- CONTEXT_SUMMARY\n## Files Explored\n- src/a.ts — module A\nCONTEXT_SUMMARY -->',
        'utf-8',
      );
      return DEFAULT_CLAUDE_RESULT;
    });

    const task: Task = { id: 't1', prompt: 'task.md', agent: 'test-agent' };
    runTask('t1', task, ctx, []);

    const summaryFile = join(ctx.contextDir, 't1.md');
    expect(existsSync(summaryFile)).toBe(true);
    const content = readFileSync(summaryFile, 'utf-8');
    expect(content).toContain('## Files Explored');
    expect(content).toContain('src/a.ts');
    // And it must NOT leak into outputs/ (which is tracked by git for reviews)
    expect(existsSync(join(ctx.outputsDir, 'context-t1.md'))).toBe(false);
  });

  it('does not create summary file when log has no summary markers', () => {
    mockRunClaude.mockImplementation((opts) => {
      writeFileSync(opts.logFile, 'output without summary', 'utf-8');
      return DEFAULT_CLAUDE_RESULT;
    });

    const task: Task = { id: 't1', prompt: 'task.md', agent: 'test-agent' };
    runTask('t1', task, ctx, []);

    const summaryFile = join(ctx.contextDir, 't1.md');
    expect(existsSync(summaryFile)).toBe(false);
  });

  it('injects prior task context when completedTaskIds have summaries', () => {
    // Pre-create a summary file for a prior task
    writeFileSync(
      join(ctx.contextDir, 'prev-task.md'),
      '## Files Explored\n- src/prev.ts — previous module',
    );

    const task: Task = { id: 't2', prompt: 'task.md', agent: 'test-agent' };
    runTask('t2', task, ctx, ['prev-task']);

    const calledPrompt = mockRunClaude.mock.calls[0][0].prompt as string;
    expect(calledPrompt).toContain('## Prior Task Context');
    expect(calledPrompt).toContain('prev-task');
    expect(calledPrompt).toContain('src/prev.ts');
  });

  it('does not inject prior context when completedTaskIds is empty', () => {
    const task: Task = { id: 't1', prompt: 'task.md', agent: 'test-agent' };
    runTask('t1', task, ctx, []);

    const calledPrompt = mockRunClaude.mock.calls[0][0].prompt as string;
    expect(calledPrompt).not.toContain('## Prior Task Context');
  });

  it('includes verify command instruction in task prompt when verify is set', () => {
    mockRunShellCommand.mockReturnValue({ success: true, output: '' });

    const task: Task = {
      id: 't1',
      prompt: 'task.md',
      agent: 'test-agent',
      verify: 'npm test',
    };
    runTask('t1', task, ctx, []);

    const calledPrompt = mockRunClaude.mock.calls[0][0].prompt as string;
    expect(calledPrompt).toContain('## Verify command');
    expect(calledPrompt).toContain('npm test');
  });

  it('does not include verify command instruction when verify is not set', () => {
    const task: Task = { id: 't1', prompt: 'task.md', agent: 'test-agent' };
    runTask('t1', task, ctx, []);

    const calledPrompt = mockRunClaude.mock.calls[0][0].prompt as string;
    expect(calledPrompt).not.toContain('## Verify command');
  });

  // --- VERDICT handling tests ---

  it('throws and skips commit when verdict is FAIL', () => {
    mockRunClaude.mockImplementation((opts) => {
      writeFileSync(
        opts.logFile,
        '<!-- VERDICT\nFAIL\nreason: missing prerequisite\nVERDICT -->',
        'utf-8',
      );
      return DEFAULT_CLAUDE_RESULT;
    });

    const task: Task = { id: 't1', prompt: 'task.md', agent: 'test-agent' };

    expect(() => runTask('t1', task, ctx, [])).toThrow('VERDICT FAIL');
    expect(mockGitAdd).not.toHaveBeenCalled();
    expect(mockGitCommit).not.toHaveBeenCalled();
  });

  it('commits staged changes and throws when verdict is PARTIAL', () => {
    mockRunClaude.mockImplementation((opts) => {
      writeFileSync(
        opts.logFile,
        '<!-- VERDICT\nPARTIAL\nreason: upstream gap\nVERDICT -->',
        'utf-8',
      );
      return DEFAULT_CLAUDE_RESULT;
    });
    mockGitHasStagedChanges.mockReturnValue(true);

    const task: Task = { id: 't1', prompt: 'task.md', agent: 'test-agent' };

    expect(() => runTask('t1', task, ctx, [])).toThrow('VERDICT PARTIAL');
    expect(mockGitAdd).toHaveBeenCalledOnce();
    expect(mockGitCommit).toHaveBeenCalledWith('runnel: t1');
  });

  it('throws without committing when verdict is PARTIAL but no staged changes', () => {
    mockRunClaude.mockImplementation((opts) => {
      writeFileSync(
        opts.logFile,
        '<!-- VERDICT\nPARTIAL\nreason: nothing to commit\nVERDICT -->',
        'utf-8',
      );
      return DEFAULT_CLAUDE_RESULT;
    });
    mockGitHasStagedChanges.mockReturnValue(false);

    const task: Task = { id: 't1', prompt: 'task.md', agent: 'test-agent' };

    expect(() => runTask('t1', task, ctx, [])).toThrow('VERDICT PARTIAL');
    expect(mockGitAdd).toHaveBeenCalledOnce();
    expect(mockGitCommit).not.toHaveBeenCalled();
  });

  it('proceeds normally when verdict markers are absent', () => {
    mockRunClaude.mockImplementation((opts) => {
      writeFileSync(opts.logFile, 'no verdict markers here', 'utf-8');
      return DEFAULT_CLAUDE_RESULT;
    });

    const task: Task = { id: 't1', prompt: 'task.md', agent: 'test-agent' };
    runTask('t1', task, ctx, []);

    expect(mockGitCommit).toHaveBeenCalledWith('runnel: t1');
  });

  it('does not append summary instruction to verify-fix prompts', () => {
    mockRunShellCommand
      .mockReturnValueOnce({ success: false, output: 'error' })
      .mockReturnValueOnce({ success: true, output: '' });

    const task: Task = {
      id: 't1',
      prompt: 'task.md',
      agent: 'test-agent',
      verify: 'npm test',
    };
    runTask('t1', task, ctx, []);

    // Fix prompt (second call) should NOT have summary instruction
    const fixPrompt = mockRunClaude.mock.calls[1][0].prompt as string;
    expect(fixPrompt).not.toContain('## Context Summary (Required)');
  });

  // --- outputsDir undefined guard ---

  it('omits output directory section when ctx.outputsDir is undefined', () => {
    const ctxNoOutputs: RunContext = { ...ctx, outputsDir: undefined };
    const task: Task = { id: 't1', prompt: 'task.md', agent: 'test-agent' };
    runTask('t1', task, ctxNoOutputs, []);

    const calledPrompt = mockRunClaude.mock.calls[0][0].prompt as string;
    expect(calledPrompt).not.toContain('## Output directory');
    expect(calledPrompt).not.toContain('undefined');
  });

  it('includes output directory section when ctx.outputsDir is defined', () => {
    const task: Task = { id: 't1', prompt: 'task.md', agent: 'test-agent' };
    runTask('t1', task, ctx, []);

    const calledPrompt = mockRunClaude.mock.calls[0][0].prompt as string;
    expect(calledPrompt).toContain('## Output directory');
    expect(calledPrompt).toContain(ctx.outputsDir);
  });

  // --- Response-as-output flow: auto-save to outputs/<taskId>.md ---

  it('saves OUTPUT marker block to outputs/<taskId>.md when flow is spec', () => {
    mockRunClaude.mockImplementation((opts) => {
      writeFileSync(
        opts.logFile,
        'narrative\n<!-- OUTPUT\nspec document body\nOUTPUT -->\nmore narrative',
        'utf-8',
      );
      return DEFAULT_CLAUDE_RESULT;
    });

    const specCtx: RunContext = { ...ctx, flow: 'spec' };
    const task: Task = { id: 't1', prompt: 'task.md', agent: 'test-agent' };
    runTask('t1', task, specCtx, []);

    const outputFile = join(ctx.outputsDir as string, 't1.md');
    expect(existsSync(outputFile)).toBe(true);
    expect(readFileSync(outputFile, 'utf-8')).toBe('spec document body');
  });

  it('saves OUTPUT marker block to outputs/<taskId>.md when flow is design', () => {
    mockRunClaude.mockImplementation((opts) => {
      writeFileSync(
        opts.logFile,
        '<!-- OUTPUT\ndesign document body\nOUTPUT -->',
        'utf-8',
      );
      return DEFAULT_CLAUDE_RESULT;
    });

    const designCtx: RunContext = { ...ctx, flow: 'design' };
    const task: Task = { id: 't1', prompt: 'task.md', agent: 'test-agent' };
    runTask('t1', task, designCtx, []);

    const outputFile = join(ctx.outputsDir as string, 't1.md');
    expect(existsSync(outputFile)).toBe(true);
    expect(readFileSync(outputFile, 'utf-8')).toBe('design document body');
  });

  it('excludes VERDICT and CONTEXT_SUMMARY from saved output', () => {
    mockRunClaude.mockImplementation((opts) => {
      writeFileSync(
        opts.logFile,
        '<!-- OUTPUT\nclean deliverable\nOUTPUT -->\n\n<!-- VERDICT\nPASS\nVERDICT -->\n\n<!-- CONTEXT_SUMMARY\n## Files\n- x.ts\nCONTEXT_SUMMARY -->',
        'utf-8',
      );
      return DEFAULT_CLAUDE_RESULT;
    });

    const designCtx: RunContext = { ...ctx, flow: 'design' };
    const task: Task = { id: 't1', prompt: 'task.md', agent: 'test-agent' };
    runTask('t1', task, designCtx, []);

    const outputFile = join(ctx.outputsDir as string, 't1.md');
    const saved = readFileSync(outputFile, 'utf-8');
    expect(saved).toBe('clean deliverable');
    expect(saved).not.toContain('VERDICT');
    expect(saved).not.toContain('CONTEXT_SUMMARY');
  });

  it('throws TASK_OUTPUT_MISSING when response-as-output flow has no OUTPUT marker', () => {
    mockRunClaude.mockImplementation((opts) => {
      writeFileSync(opts.logFile, 'narrative without markers', 'utf-8');
      return DEFAULT_CLAUDE_RESULT;
    });

    const designCtx: RunContext = { ...ctx, flow: 'design' };
    const task: Task = { id: 't1', prompt: 'task.md', agent: 'test-agent' };

    let caught: RunnelError | undefined;
    try {
      runTask('t1', task, designCtx, []);
    } catch (e) {
      caught = e as RunnelError;
    }
    expect(caught?.code).toBe('TASK_OUTPUT_MISSING');
    expect(mockGitCommit).not.toHaveBeenCalled();
    expect(existsSync(join(ctx.outputsDir as string, 't1.md'))).toBe(false);
  });

  it('does not write outputs/<taskId>.md when flow is impl', () => {
    mockRunClaude.mockImplementation((opts) => {
      writeFileSync(opts.logFile, 'impl agent response', 'utf-8');
      return DEFAULT_CLAUDE_RESULT;
    });

    const task: Task = { id: 't1', prompt: 'task.md', agent: 'test-agent' };
    runTask('t1', task, ctx, []);

    const outputFile = join(ctx.outputsDir as string, 't1.md');
    expect(existsSync(outputFile)).toBe(false);
  });

  it('does not write outputs/<taskId>.md when flow is e2e', () => {
    mockRunClaude.mockImplementation((opts) => {
      writeFileSync(opts.logFile, 'e2e agent response', 'utf-8');
      return DEFAULT_CLAUDE_RESULT;
    });

    const e2eCtx: RunContext = { ...ctx, flow: 'e2e' };
    const task: Task = { id: 't1', prompt: 'task.md', agent: 'test-agent' };
    runTask('t1', task, e2eCtx, []);

    const outputFile = join(ctx.outputsDir as string, 't1.md');
    expect(existsSync(outputFile)).toBe(false);
  });

  it('uses OUTPUT-marker prompt wording when flow is spec', () => {
    mockRunClaude.mockImplementation((opts) => {
      writeFileSync(opts.logFile, '<!-- OUTPUT\nbody\nOUTPUT -->', 'utf-8');
      return DEFAULT_CLAUDE_RESULT;
    });

    const specCtx: RunContext = { ...ctx, flow: 'spec' };
    const task: Task = { id: 't1', prompt: 'task.md', agent: 'test-agent' };
    runTask('t1', task, specCtx, []);

    const calledPrompt = mockRunClaude.mock.calls[0][0].prompt as string;
    expect(calledPrompt).toContain('## Output (Required)');
    expect(calledPrompt).toContain('OUTPUT');
    expect(calledPrompt).toContain(join(ctx.outputsDir as string, 't1.md'));
    expect(calledPrompt).toContain('do not have the Write tool');
    expect(calledPrompt).not.toContain('## Output directory');
  });

  it('uses directory-hint prompt wording when flow is impl', () => {
    const task: Task = { id: 't1', prompt: 'task.md', agent: 'test-agent' };
    runTask('t1', task, ctx, []);

    const calledPrompt = mockRunClaude.mock.calls[0][0].prompt as string;
    expect(calledPrompt).toContain('## Output directory');
    expect(calledPrompt).toContain('Write any output documents');
    expect(calledPrompt).not.toContain('saved automatically');
  });

  it('saves OUTPUT block on VERDICT PARTIAL for spec flow when present', () => {
    mockRunClaude.mockImplementation((opts) => {
      writeFileSync(
        opts.logFile,
        '<!-- OUTPUT\npartial spec body\nOUTPUT -->\n<!-- VERDICT\nPARTIAL\nreason: upstream gap\nVERDICT -->',
        'utf-8',
      );
      return DEFAULT_CLAUDE_RESULT;
    });
    mockGitHasStagedChanges.mockReturnValue(true);

    const specCtx: RunContext = { ...ctx, flow: 'spec' };
    const task: Task = { id: 't1', prompt: 'task.md', agent: 'test-agent' };

    expect(() => runTask('t1', task, specCtx, [])).toThrow('VERDICT PARTIAL');

    const outputFile = join(ctx.outputsDir as string, 't1.md');
    expect(existsSync(outputFile)).toBe(true);
    expect(readFileSync(outputFile, 'utf-8')).toBe('partial spec body');
  });

  it('VERDICT PARTIAL without OUTPUT block does not error and skips save', () => {
    mockRunClaude.mockImplementation((opts) => {
      writeFileSync(
        opts.logFile,
        '<!-- VERDICT\nPARTIAL\nreason: nothing produced yet\nVERDICT -->',
        'utf-8',
      );
      return DEFAULT_CLAUDE_RESULT;
    });
    mockGitHasStagedChanges.mockReturnValue(false);

    const specCtx: RunContext = { ...ctx, flow: 'spec' };
    const task: Task = { id: 't1', prompt: 'task.md', agent: 'test-agent' };

    let caught: RunnelError | undefined;
    try {
      runTask('t1', task, specCtx, []);
    } catch (e) {
      caught = e as RunnelError;
    }
    expect(caught?.code).toBe('TASK_VERDICT_PARTIAL');
    expect(existsSync(join(ctx.outputsDir as string, 't1.md'))).toBe(false);
  });

  it('does not save outputs/<taskId>.md on VERDICT FAIL for spec flow', () => {
    mockRunClaude.mockImplementation((opts) => {
      writeFileSync(
        opts.logFile,
        'failed body\n<!-- VERDICT\nFAIL\nreason: nothing\nVERDICT -->',
        'utf-8',
      );
      return DEFAULT_CLAUDE_RESULT;
    });

    const specCtx: RunContext = { ...ctx, flow: 'spec' };
    const task: Task = { id: 't1', prompt: 'task.md', agent: 'test-agent' };

    expect(() => runTask('t1', task, specCtx, [])).toThrow('VERDICT FAIL');

    const outputFile = join(ctx.outputsDir as string, 't1.md');
    expect(existsSync(outputFile)).toBe(false);
  });

  // --- CLAUDE error re-wrap: no double prefix ---

  it('re-throws CLAUDE_EXEC_FAILED as TASK_AGENT_FAILED without double code prefix', () => {
    mockRunClaude.mockImplementation(() => {
      throw new RunnelError('CLAUDE_EXEC_FAILED', 'exit 1 stderr: boom');
    });

    let caught: RunnelError | undefined;
    try {
      const task: Task = { id: 't1', prompt: 'task.md', agent: 'test-agent' };
      runTask('t1', task, ctx, []);
    } catch (e) {
      caught = e as RunnelError;
    }
    expect(caught?.code).toBe('TASK_AGENT_FAILED');
    expect(caught?.message).toBe('TASK_AGENT_FAILED: exit 1 stderr: boom');
    expect(caught?.message).not.toContain('CLAUDE_EXEC_FAILED');
  });
});
