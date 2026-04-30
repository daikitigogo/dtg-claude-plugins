import { randomUUID } from 'node:crypto';
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

export function atomicWrite(filePath: string, data: string): void {
  const tmpFile = join(dirname(filePath), `.status-${randomUUID()}.tmp`);
  writeFileSync(tmpFile, data, 'utf-8');
  renameSync(tmpFile, filePath);
}

export function readJsonFile<T>(filePath: string): T {
  return JSON.parse(readFileSync(filePath, 'utf-8')) as T;
}
