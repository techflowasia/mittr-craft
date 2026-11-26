import { describe, expect, it } from 'vitest';

import { TunnelCliError, EXIT_CODE } from './cli-errors.js';
import { WAIT_SLICE_SECONDS, waitWithRetries } from './cli-wait.js';

const sliceEnded = (seconds) => new TunnelCliError(`Session did not become idle within ${seconds} seconds`, EXIT_CODE.GENERAL_ERROR);
const fetchFailed = (code = 'UND_ERR_HEADERS_TIMEOUT') => new TypeError('fetch failed', { cause: Object.assign(new Error('socket'), { code }) });

const clock = () => {
  let at = 0;
  const sleeps = [];
  return {
    now: () => at,
    sleep: async (ms) => { sleeps.push(ms); at += ms; },
    pass: (seconds) => { at += seconds * 1000; },
    sleeps,
  };
};

describe('waitWithRetries', () => {
  it('waits in slices no longer than the server can hold a request, until the session settles', async () => {
    const time = clock();
    const slices = [];
    const answer = await waitWithRetries({
      timeoutSeconds: 600,
      now: time.now,
      sleep: time.sleep,
      attempt: async (slice) => {
        slices.push(slice);
        if (slices.length < 3) {
          time.pass(slice);
          throw sliceEnded(slice);
        }
        return { sessionStatus: { type: 'idle' } };
      },
    });
    expect(answer).toEqual({ sessionStatus: { type: 'idle' } });
    expect(WAIT_SLICE_SECONDS).toBeLessThan(300);
    expect(slices).toEqual([WAIT_SLICE_SECONDS, WAIT_SLICE_SECONDS, 600 - 2 * WAIT_SLICE_SECONDS]);
  });

  it('retries a connection that failed while the session was still busy', async () => {
    const time = clock();
    let calls = 0;
    const answer = await waitWithRetries({
      timeoutSeconds: 600,
      now: time.now,
      sleep: time.sleep,
      attempt: async () => {
        calls += 1;
        if (calls === 1) throw fetchFailed();
        if (calls === 2) throw fetchFailed('ECONNREFUSED');
        return { ok: true };
      },
    });
    expect(answer).toEqual({ ok: true });
    expect(calls).toBe(3);
    expect(time.sleeps.length).toBe(2);
  });

  it('ends at the overall timeout and names the whole wait', async () => {
    const time = clock();
    const error = await waitWithRetries({
      timeoutSeconds: 600,
      now: time.now,
      sleep: time.sleep,
      attempt: async (slice) => {
        time.pass(slice);
        throw sliceEnded(slice);
      },
    }).catch((caught) => caught);
    expect(error).toBeInstanceOf(TunnelCliError);
    expect(error.message).toBe('Session did not become idle within 600 seconds');
    expect(error.exitCode).toBe(EXIT_CODE.GENERAL_ERROR);
  });

  it('gives back a connection that keeps failing once the wait is over', async () => {
    const time = clock();
    const error = await waitWithRetries({
      timeoutSeconds: 20,
      now: time.now,
      sleep: time.sleep,
      attempt: async () => { throw fetchFailed('ECONNREFUSED'); },
    }).catch((caught) => caught);
    expect(error).toBeInstanceOf(TypeError);
    expect(time.now()).toBeLessThanOrEqual(20_000);
  });

  it('passes any other failure through at once', async () => {
    const time = clock();
    let calls = 0;
    const missing = new TunnelCliError('Session not found', EXIT_CODE.USAGE_ERROR);
    const error = await waitWithRetries({
      timeoutSeconds: 600,
      now: time.now,
      sleep: time.sleep,
      attempt: async () => { calls += 1; throw missing; },
    }).catch((caught) => caught);
    expect(error).toBe(missing);
    expect(calls).toBe(1);
  });
});
