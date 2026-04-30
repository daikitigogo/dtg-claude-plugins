import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { atomicWrite, readJsonFile } from '../../src/infra/fs.js';

describe('atomicWrite', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = join(
      tmpdir(),
      `runnel-test-fs-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    );
    mkdirSync(tmpDir, { recursive: true });
  });

  it('writes data to a file', () => {
    const filePath = join(tmpDir, 'test.txt');
    atomicWrite(filePath, 'hello world');
    expect(readFileSync(filePath, 'utf-8')).toBe('hello world');
  });

  it('overwrites existing file content', () => {
    const filePath = join(tmpDir, 'test.txt');
    atomicWrite(filePath, 'first');
    atomicWrite(filePath, 'second');
    expect(readFileSync(filePath, 'utf-8')).toBe('second');
  });
});

describe('readJsonFile', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = join(
      tmpdir(),
      `runnel-test-fs-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    );
    mkdirSync(tmpDir, { recursive: true });
  });

  it('reads and parses a JSON file', () => {
    const filePath = join(tmpDir, 'data.json');
    writeFileSync(filePath, JSON.stringify({ key: 'value' }), 'utf-8');
    const result = readJsonFile<{ key: string }>(filePath);
    expect(result).toEqual({ key: 'value' });
  });

  it('throws if the file does not exist', () => {
    expect(() => readJsonFile(join(tmpDir, 'missing.json'))).toThrow();
  });

  it('throws if the file contains invalid JSON', () => {
    const filePath = join(tmpDir, 'bad.json');
    writeFileSync(filePath, 'not json', 'utf-8');
    expect(() => readJsonFile(filePath)).toThrow();
  });
});
