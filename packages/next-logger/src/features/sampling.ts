/**
 * Log sampling: keep a fraction of a noisy logger's calls.
 *
 * Sampling is deterministic (an evenly spaced counter, not `Math.random`), so
 * a rate of `0.25` keeps exactly every fourth call.
 */

import type { Logger } from "../core/logger.js";
import { mapLogger } from "../core/logger.js";

/** The rate used when `LOG_SAMPLE_RATE` is unset: keep everything. */
export const DEFAULT_SAMPLE_RATE = 1.0;

/**
 * Returns a gate that runs the callback for a `rate` fraction of calls
 * (`rate` ≤ 0 or non-finite: never; ≥ 1: always).
 */
export function createSamplingWrapper(rate: number): (fn: () => void) => void {
  if (!Number.isFinite(rate) || rate <= 0) return () => {};
  if (rate >= 1) return (fn) => fn();
  let count = 0;
  return (fn) => {
    count += 1;
    if (Math.floor(count * rate) > Math.floor((count - 1) * rate)) fn();
  };
}

/**
 * Reads `LOG_SAMPLE_RATE` (a number, clamped to `[0, 1]`); unset or invalid
 * means {@link DEFAULT_SAMPLE_RATE}.
 */
export function resolveSampleRate(): number {
  const raw = process.env.LOG_SAMPLE_RATE;
  if (raw == null || raw.trim() === "") return DEFAULT_SAMPLE_RATE;
  const rate = Number(raw);
  if (!Number.isFinite(rate)) return DEFAULT_SAMPLE_RATE;
  return Math.min(1, Math.max(0, rate));
}

/** Options for {@link sampleLogger}. */
export interface SampleOptions {
  /**
   * Methods that are never sampled (default `["error", "fatal"]`): dropping
   * errors to save volume is almost never what you want. Pass `[]` to sample
   * every method.
   */
  readonly always?: readonly string[];
}

/**
 * Returns a logger that keeps a `rate` fraction of calls. Errors and fatals
 * always pass (see {@link SampleOptions.always}). Each `withTag` child has
 * its own counter.
 */
export function sampleLogger(logger: Logger, rate: number, options: SampleOptions = {}): Logger {
  const always = new Set(options.always ?? ["error", "fatal"]);
  const gate = createSamplingWrapper(rate);
  return mapLogger(
    logger,
    (method, args, forward) => {
      if (always.has(method)) forward(args);
      else gate(() => forward(args));
    },
    (child) => sampleLogger(child, rate, options),
  );
}
