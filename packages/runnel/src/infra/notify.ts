import { execFileSync } from 'node:child_process';
import { constants, accessSync } from 'node:fs';
import { expandTilde } from './process.js';

export function notify(command: string | undefined, message: string): void {
  if (!command) return;

  const expanded = expandTilde(command);

  try {
    accessSync(expanded, constants.X_OK);
  } catch {
    return;
  }

  try {
    execFileSync(expanded, [message], { stdio: 'ignore' });
  } catch {
    // Swallow errors (fire-and-forget)
  }
}
