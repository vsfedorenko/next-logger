/**
 * The consola backend — the default.
 */

import consola, { type ConsolaInstance, type ConsolaOptions } from "consola";
import { defineBackend, hasBackend, type BackendAdapter, type Logger } from "../core/backend.js";
import { resolveFormat } from "../core/env.js";
import { guardedStream } from "../core/guard.js";
import { nodeStream } from "../core/runtime.js";
import { mergeConsolaOptions } from "../core/defaults.js";
import { createJsonReporter } from "../reporters/json.js";

/**
 * Creates a consola instance from options merged over the library defaults
 * (`LOG_LEVEL`, timestamps). With `LOG_FORMAT=json` the pretty reporter is
 * swapped for the JSON reporter.
 */
export function createConsolaLogger(options: Partial<ConsolaOptions> = {}): ConsolaInstance {
  const stdout = nodeStream("stdout");
  const stderr = nodeStream("stderr");
  const instance = consola.create({
    // Consola can write after the log call returns (throttled repeats);
    // guarded streams keep that output out of the stream capture too.
    ...(stdout && { stdout: guardedStream(stdout) }),
    ...(stderr && { stderr: guardedStream(stderr) }),
    ...mergeConsolaOptions(options),
  });
  if (resolveFormat() === "json") instance.setReporters([createJsonReporter()]);
  return instance;
}

/** Returns the consola {@link BackendAdapter} (what `defineBackend("consola")` registers). */
export function createConsolaBackend(): BackendAdapter {
  return (options) => createConsolaLogger(options as Partial<ConsolaOptions>) as unknown as Logger;
}

/** Registers the consola backend as `"consola"`. Safe to call repeatedly. */
export function registerConsolaBackend(): void {
  defineBackend("consola", createConsolaBackend());
}

if (!hasBackend("consola")) registerConsolaBackend();
