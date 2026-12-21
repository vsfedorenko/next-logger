/**
 * The reentrancy guard.
 *
 * The console patch and the stream capture both route output INTO the logger,
 * and the logger's reporters write output back OUT to `process.stdout` /
 * `process.stderr` (and sometimes `console.*`). Without a guard that output
 * would be captured again, logged again, and so on.
 *
 * Every dispatch into the logger runs inside {@link runInPipeline}. While it
 * runs, {@link inPipeline} is true and the patches step aside: console calls
 * go to the original `console`, stream writes go to the real `write`. The
 * depth counter is process-wide so that two copies of this package (Turbopack
 * bundles, HMR) share one guard.
 */

import { globalSingleton } from "./global.js";

const state = globalSingleton("pipeline-guard", () => ({ depth: 0 }));

/** True while the logger pipeline is running (synchronously) on this stack. */
export function inPipeline(): boolean {
  return state.depth > 0;
}

/** Runs `fn` with the pipeline guard raised. */
export function runInPipeline<T>(fn: () => T): T {
  state.depth++;
  try {
    return fn();
  } finally {
    state.depth--;
  }
}

/**
 * Wraps a stream so that every `write()` runs with the guard raised — for
 * output the logger produces later than the log call itself (consola's
 * throttled "repeated N times" lines, for one). Everything else is forwarded
 * to the real stream.
 */
export function guardedStream<S extends NodeJS.WritableStream>(stream: S): S {
  return new Proxy(stream, {
    get(target, prop) {
      if (prop === "write") {
        return (...args: unknown[]) =>
          runInPipeline(() => (target.write as (...a: unknown[]) => boolean).apply(target, args));
      }
      const value: unknown = Reflect.get(target, prop, target);
      return typeof value === "function" ? (value as (...a: unknown[]) => unknown).bind(target) : value;
    },
  });
}
