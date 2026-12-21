/**
 * The console patch: routes `console.{log,info,debug,warn,error}` through the
 * logger.
 *
 * Next.js' own logger writes through the same global `console`, so patching
 * it captures Next.js output too — without touching Next.js internals, which
 * Turbopack bundles out of reach anyway. A call whose first string looks like
 * Next.js output is tagged `next.js`, everything else `console`.
 *
 * Guarantees:
 * - **No loops.** While the logger runs (see `core/guard`), console calls go
 *   to the original `console`, so a reporter that prints via `console.*` works.
 * - **Never lossy, never throwing.** If the logger throws, the call falls back
 *   to the original method.
 * - **Single instance.** Patching again (HMR, a second copy of the package)
 *   first restores the originals, so patches never stack.
 */

import { globalSingleton } from "../core/global.js";
import { inPipeline, runInPipeline } from "../core/guard.js";
import type { Logger, LogMethodName } from "../core/logger.js";
import type { LogFunction } from "../core/types.js";
import { NEXT_TAG, isNextLog } from "./next.js";
import { isEmptyMessage, skipEmpty } from "./util.js";

/** The console methods that are patched. */
export const CONSOLE_METHODS = ["log", "debug", "info", "warn", "error"] as const;

/** A patched console method name. */
export type ConsoleMethodName = (typeof CONSOLE_METHODS)[number];

/** Console method → logger method (`log` maps to `info`). */
const TO_LOGGER: Readonly<Record<ConsoleMethodName, LogMethodName>> = {
  log: "info",
  info: "info",
  debug: "debug",
  warn: "warn",
  error: "error",
};

/**
 * Returns a function that logs through `logger` tagged `tag`, at the level
 * matching the console method (`log`/`info` → info; unknown → info), and
 * drops empty calls.
 */
export function routeConsoleMethod(
  method: ConsoleMethodName | string,
  logger: Logger,
  tag: string,
): LogFunction {
  const child = logger.withTag(tag);
  const name = TO_LOGGER[method as ConsoleMethodName] ?? "info";
  return skipEmpty((...args: unknown[]) => child[name](...args));
}

interface PatchState {
  originals?: Record<ConsoleMethodName, LogFunction>;
  patched?: Record<ConsoleMethodName, LogFunction>;
}

const state = globalSingleton<PatchState>("console-patch", () => ({}));

/**
 * Restores the original console methods. A method someone else has replaced
 * since the patch is left alone.
 */
export function unpatchConsole(): void {
  const { originals, patched } = state;
  if (!originals || !patched) return;
  for (const method of CONSOLE_METHODS) {
    if (console[method] === patched[method]) console[method] = originals[method];
  }
  state.originals = undefined;
  state.patched = undefined;
}

/**
 * Patches the global `console` to log through `logger`. Returns a function
 * that restores the original methods.
 */
export function patchConsole(logger: Logger): () => void {
  unpatchConsole();
  const originals = {} as Record<ConsoleMethodName, LogFunction>;
  const patched = {} as Record<ConsoleMethodName, LogFunction>;
  for (const method of CONSOLE_METHODS) originals[method] = console[method];

  const children = new Map<string, Logger>();
  const tagged = (tag: string): Logger => {
    let child = children.get(tag);
    if (!child) {
      child = logger.withTag(tag);
      children.set(tag, child);
    }
    return child;
  };

  for (const method of CONSOLE_METHODS) {
    const original = originals[method];
    const target = TO_LOGGER[method];
    patched[method] = function patchedConsoleMethod(...args: unknown[]): void {
      if (inPipeline()) {
        original.apply(console, args);
        return;
      }
      if (isEmptyMessage(args)) return;
      try {
        runInPipeline(() => tagged(isNextLog(args) ? NEXT_TAG : "console")[target](...args));
      } catch {
        runInPipeline(() => original.apply(console, args));
      }
    };
    console[method] = patched[method];
  }
  state.originals = originals;
  state.patched = patched;
  return unpatchConsole;
}
