import type { SpawnSyncReturns } from 'node:child_process';

type SpawnResult = SpawnSyncReturns<string>;

const DEFAULT_RESULT: SpawnResult = {
  status: 0,
  stdout: '',
  stderr: '',
  pid: 1,
  output: [],
  signal: null,
};

function makeResult(overrides: Partial<SpawnResult> = {}): SpawnResult {
  return { ...DEFAULT_RESULT, ...overrides };
}

interface GitMockOptions {
  diffOutput?: string;
  hasStagedChanges?: boolean;
  revParseOutput?: string;
}

function handleGit(args: string[], options: GitMockOptions = {}): SpawnResult {
  const {
    diffOutput = 'diff content',
    hasStagedChanges = true,
    revParseOutput = 'mocksha\n',
  } = options;

  if (args[0] === 'diff' && args.some((a) => a.includes('..'))) {
    return makeResult({ stdout: diffOutput });
  }
  if (args[0] === 'diff' && args[1] === '--cached') {
    return makeResult({ status: hasStagedChanges ? 1 : 0 });
  }
  if (args[0] === 'rev-parse') {
    return makeResult({ stdout: revParseOutput });
  }
  return makeResult();
}

export interface MockSpawnConfig {
  claudeOutputs?: (string | { stdout: string; status: number })[];
  git?: GitMockOptions;
  bashHandler?: (args: string[]) => SpawnResult;
}

export interface MockSpawnResult {
  handler: (cmd: unknown, args: unknown) => SpawnResult;
  getClaudeCallCount: () => number;
}

export function createMockSpawn(config: MockSpawnConfig = {}): MockSpawnResult {
  let claudeCall = 0;

  const handler = (cmd: unknown, args: unknown): SpawnResult => {
    const argsArr = args as string[];

    if (cmd === 'claude') {
      const output = config.claudeOutputs?.[claudeCall];
      claudeCall++;
      if (typeof output === 'object' && output !== null) {
        return makeResult({ stdout: output.stdout, status: output.status });
      }
      return makeResult({
        stdout: typeof output === 'string' ? output : 'review output',
      });
    }

    if (cmd === 'git') {
      return handleGit(argsArr, config.git);
    }

    if (cmd === 'bash' && config.bashHandler) {
      return config.bashHandler(argsArr);
    }

    return makeResult();
  };

  return { handler, getClaudeCallCount: () => claudeCall };
}

export { makeResult, type SpawnResult };
