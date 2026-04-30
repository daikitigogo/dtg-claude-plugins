import { spawnSync } from 'node:child_process';

export function gitAdd(): void {
  spawnSync('git', ['add', '-A'], { stdio: 'ignore' });
}

/**
 * Check whether the working tree has any uncommitted changes
 * (staged, unstaged, or untracked). Used as a precondition for runs
 * so that task commits do not pick up unrelated user edits.
 */
export function gitHasUncommittedChanges(): boolean {
  const result = spawnSync('git', ['status', '--porcelain'], {
    encoding: 'utf-8',
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  return (result.stdout ?? '').trim().length > 0;
}

export function gitHasStagedChanges(): boolean {
  const result = spawnSync('git', ['diff', '--cached', '--quiet'], {
    stdio: 'ignore',
  });
  return result.status !== 0;
}

export function gitCommit(message: string): void {
  spawnSync('git', ['commit', '-m', message], { stdio: 'ignore' });
}

export function gitDiff(base: string): string {
  const result = spawnSync('git', ['diff', `${base}..HEAD`], {
    encoding: 'utf-8',
    stdio: ['pipe', 'pipe', 'pipe'],
    maxBuffer: 50 * 1024 * 1024,
  });
  return result.stdout ?? '';
}

export function gitRevParseHead(): string {
  const result = spawnSync('git', ['rev-parse', 'HEAD'], {
    encoding: 'utf-8',
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  return (result.stdout ?? '').trim();
}
