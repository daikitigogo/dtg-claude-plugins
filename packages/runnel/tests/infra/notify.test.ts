import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { notify } from '../../src/infra/notify.js';

describe('notify', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = join(
      tmpdir(),
      `runnel-test-notify-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    );
    mkdirSync(tmpDir, { recursive: true });
  });

  it('no command configured: does nothing', () => {
    notify(undefined, 'hello');
  });

  it('command not executable: skips silently', () => {
    const cmdPath = join(tmpDir, 'not_executable');
    writeFileSync(cmdPath, '#!/bin/bash\n');
    notify(cmdPath, 'hello');
  });

  it('executable command receives the message argument', () => {
    const receivedFile = join(tmpDir, 'received.txt');
    const script = `#!/bin/bash\necho "$1" > "${receivedFile}"\n`;
    const scriptPath = join(tmpDir, 'my_notifier');
    writeFileSync(scriptPath, script);
    chmodSync(scriptPath, 0o755);

    notify(scriptPath, 'task done');
    expect(readFileSync(receivedFile, 'utf-8').trim()).toBe('task done');
  });

  it('swallows errors from failing commands', () => {
    const scriptPath = join(tmpDir, 'fail_notifier');
    writeFileSync(scriptPath, '#!/bin/bash\nexit 1\n');
    chmodSync(scriptPath, 0o755);

    // Should not throw
    notify(scriptPath, 'hello');
  });
});
