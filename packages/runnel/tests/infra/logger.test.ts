import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RunnelError, die, log } from '../../src/infra/logger.js';

describe('RunnelError', () => {
  it('is an instance of Error', () => {
    const err = new RunnelError('TASK_NO_CHANGES', 'test');
    expect(err).toBeInstanceOf(Error);
  });

  it('has name "RunnelError"', () => {
    const err = new RunnelError('TASK_NO_CHANGES', 'test');
    expect(err.name).toBe('RunnelError');
  });

  it('exposes the code property', () => {
    const err = new RunnelError('TASK_NO_CHANGES', 'something broke');
    expect(err.code).toBe('TASK_NO_CHANGES');
  });

  it('formats message as "CODE: message"', () => {
    const err = new RunnelError('TASK_NO_CHANGES', 'something broke');
    expect(err.message).toBe('TASK_NO_CHANGES: something broke');
  });
});

describe('log', () => {
  let spy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    spy = vi.spyOn(console, 'log').mockImplementation(() => undefined);
  });

  afterEach(() => {
    spy.mockRestore();
  });

  it('writes a timestamped message to console.log', () => {
    log('hello', 'world');
    expect(spy).toHaveBeenCalledOnce();
    const output = spy.mock.calls[0];
    expect(output[0]).toMatch(
      /^\[\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d{3}]$/,
    );
    expect(output[1]).toBe('hello');
    expect(output[2]).toBe('world');
  });
});

describe('die', () => {
  let spy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    spy = vi.spyOn(console, 'log').mockImplementation(() => undefined);
  });

  afterEach(() => {
    spy.mockRestore();
  });

  it('throws a RunnelError with the given code and message', () => {
    expect(() => die('STOP_REQUESTED', 'fatal message')).toThrow(RunnelError);
  });

  it('error message is formatted as "CODE: message"', () => {
    expect(() => die('STOP_REQUESTED', 'fatal message')).toThrow(
      'STOP_REQUESTED: fatal message',
    );
  });

  it('error has the correct code property', () => {
    let caught: RunnelError | undefined;
    try {
      die('VERIFY_FIX_FAILED', 'details');
    } catch (e) {
      caught = e as RunnelError;
    }
    expect(caught?.code).toBe('VERIFY_FIX_FAILED');
  });

  it('logs ERROR [CODE] message before throwing', () => {
    try {
      die('TASK_NO_CHANGES', 'my message');
    } catch {
      // expected
    }
    expect(spy).toHaveBeenCalledOnce();
    const logArgs = spy.mock.calls[0];
    // logArgs[0] is the timestamp, logArgs[1] is the message
    expect(logArgs[1]).toBe('ERROR [TASK_NO_CHANGES] my message');
  });
});
