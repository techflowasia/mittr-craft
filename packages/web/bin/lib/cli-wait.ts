import { TunnelCliError, EXIT_CODE } from './cli-errors.js';

export const WAIT_SLICE_SECONDS = 240;
const RETRY_DELAYS_MS = [1_000, 2_000, 5_000];
const SLICE_ENDED = /^Session did not become idle within \d+ seconds$/;

interface WaitOptions<Result> {
  timeoutSeconds: number;
  attempt: (sliceSeconds: number) => Promise<Result>;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

const pause = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); });

const isSliceEnded = (error: unknown) => error instanceof TunnelCliError && SLICE_ENDED.test(error.message);

const isLostConnection = (error: unknown) => error instanceof TypeError && error.message === 'fetch failed';

export const waitWithRetries = async <Result>({ timeoutSeconds, attempt, now = Date.now, sleep = pause }: WaitOptions<Result>) => {
  const deadline = now() + timeoutSeconds * 1000;
  let failures = 0;
  for (;;) {
    const remainingSeconds = Math.ceil((deadline - now()) / 1000);
    try {
      return await attempt(Math.max(1, Math.min(remainingSeconds, WAIT_SLICE_SECONDS)));
    } catch (error) {
      const sliceEnded = isSliceEnded(error);
      if (!sliceEnded && !isLostConnection(error)) throw error;
      const left = deadline - now();
      if (left <= 0) {
        if (sliceEnded) throw new TunnelCliError(`Session did not become idle within ${timeoutSeconds} seconds`, EXIT_CODE.GENERAL_ERROR);
        throw error;
      }
      if (sliceEnded) {
        failures = 0;
        continue;
      }
      await sleep(Math.min(RETRY_DELAYS_MS[Math.min(failures, RETRY_DELAYS_MS.length - 1)] ?? 1_000, left));
      failures += 1;
    }
  }
};
