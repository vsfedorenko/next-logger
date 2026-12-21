/**
 * Shared function and module shapes. Types only.
 */

/**
 * A variadic log function — the shape shared by `console.*`, consola's log
 * functions and Next.js' log methods.
 */
export type LogFunction = (...args: unknown[]) => void;

/** A Next.js log method (`next/dist/build/output/log`). */
export type NextLogFn = LogFunction;

/**
 * The shape of `next/dist/build/output/log` (Next.js 13+). Kept for typing
 * consumers that wrap Next's logger themselves; this package never imports
 * Next internals.
 */
export interface NextLogModule {
  readonly prefixes: Record<string, string>;
  wait: NextLogFn;
  error: NextLogFn;
  warn: NextLogFn;
  ready: NextLogFn;
  info: NextLogFn;
  event: NextLogFn;
  trace: NextLogFn;
  bootstrap: (message: string) => void;
  warnOnce?: NextLogFn;
  errorOnce?: NextLogFn;
}
