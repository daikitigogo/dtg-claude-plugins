import { spawnSync } from 'node:child_process';
import { homedir } from 'node:os';

export const VERIFY_MAX_RETRIES = 3;

export function expandTilde(filePath: string): string {
  if (filePath.startsWith('~')) {
    return filePath.replace(/^~/, homedir());
  }
  return filePath;
}

export function runShellCommand(command: string): {
  success: boolean;
  output: string;
} {
  const result = spawnSync('bash', ['-c', command], {
    encoding: 'utf-8',
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  const output = `${result.stdout ?? ''}${result.stderr ?? ''}`;
  return { success: result.status === 0, output };
}
