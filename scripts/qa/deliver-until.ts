/**
 * Runs mail delivery passes until the caller's own emails are sent, within a hard limit.
 *
 * One timed-run pass sends at most 50 emails, oldest first. On a long-lived QA stack, older
 * queued emails can sit ahead of a test's own two, so a single pass is not enough. The limit
 * keeps a real delivery fault from looping forever.
 */
export interface DeliveryProgress {
  /** The test's own emails that are not yet sent. */
  unsent: number;
  /** Other emails still waiting to be sent (queued or retry_wait). */
  ahead: number;
}

export interface DeliverUntilOptions {
  /** Runs one delivery pass and returns its exit code. */
  deliverPass: () => Promise<number>;
  /** Reads how many of the test's own emails are still unsent and how many others wait. */
  progress: () => Promise<DeliveryProgress>;
  maxPasses?: number;
  maxMilliseconds?: number;
  now?: () => number;
}

export interface DeliverUntilResult {
  /** Exit code of the last pass; the first non-zero code ends the loop. */
  code: number;
  passes: number;
  unsent: number;
  ahead: number;
}

export const MAX_DELIVERY_PASSES = 5;
export const MAX_DELIVERY_MILLISECONDS = 20_000;

export async function deliverUntilSent(options: DeliverUntilOptions): Promise<DeliverUntilResult> {
  const maxPasses = options.maxPasses ?? MAX_DELIVERY_PASSES;
  const maxMilliseconds = options.maxMilliseconds ?? MAX_DELIVERY_MILLISECONDS;
  const now = options.now ?? Date.now;
  const started = now();
  let passes = 0;
  let code = 0;
  let state = await options.progress();
  while (state.unsent > 0 && passes < maxPasses && now() - started < maxMilliseconds) {
    code = await options.deliverPass();
    passes += 1;
    state = await options.progress();
    if (code !== 0) break;
  }
  return { code, passes, unsent: state.unsent, ahead: state.ahead };
}
