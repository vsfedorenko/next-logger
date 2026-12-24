/**
 * Diagnostics from the library itself (a reporter that dropped a batch, a
 * missing API key). They are written straight to stderr with the pipeline
 * guard raised, so they never loop back through the patched console or the
 * stream capture, and each distinct message is printed at most once a minute.
 */

import { runInPipeline } from "./guard.js";
import { globalSingleton } from "./global.js";
import { nodeStream } from "./runtime.js";

const PREFIX = "@vsfedorenko/next-logger";
const REPEAT_MS = 60_000;

const lastPrinted = globalSingleton("internal-warn", () => new Map<string, number>());

/** Prints a library diagnostic to stderr, rate-limited per message. */
export function internalWarn(message: string): void {
  const now = Date.now();
  const last = lastPrinted.get(message);
  if (last !== undefined && now - last < REPEAT_MS) return;
  lastPrinted.set(message, now);
  const line = `${PREFIX}: ${message}\n`;
  runInPipeline(() => {
    const stderr = nodeStream("stderr");
    if (stderr?.write) {
      stderr.write(line);
    } else {
      console.warn(line.trimEnd());
    }
  });
}

/** Forgets which diagnostics were printed (tests). @internal */
export function resetInternalWarnings(): void {
  lastPrinted.clear();
}
