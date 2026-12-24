/**
 * A {@link Logger} that writes through the global `console`.
 *
 * Used where the real pipeline can't be built — the Edge Runtime, where
 * `init()` never runs and there are no output streams. Next.js forwards
 * edge `console` calls to the server process, so on `next start` they still
 * reach the patched console (and the reporters) there; on Vercel they land in
 * the function logs.
 */

import { resolveLevel } from "./env.js";
import { LOG_METHODS, type LogMethodName, type Logger } from "./logger.js";

/** consola level of each method (a call logs when its level ≤ the logger's). */
const METHOD_LEVEL: Record<LogMethodName, number> = {
  fatal: 0,
  error: 0,
  warn: 1,
  log: 2,
  info: 3,
  debug: 4,
  trace: 5,
};

/** `console` method each log method uses (`console.trace` would print a stack). */
const CONSOLE_METHOD: Record<LogMethodName, "error" | "warn" | "log" | "info" | "debug"> = {
  fatal: "error",
  error: "error",
  warn: "warn",
  log: "log",
  info: "info",
  debug: "debug",
  trace: "debug",
};

/** Options for {@link createConsoleLogger}. */
export interface ConsoleLoggerOptions {
  /**
   * Tag printed as `tag:` before each message (not `[tag]`, which the
   * Next.js output classifier would take for a Next.js line).
   */
  tag?: string;
  /** consola numeric level. Default: `LOG_LEVEL`, else `3` (info). */
  level?: number;
}

/** Creates a console-backed {@link Logger}; `withTag` children nest as `a:b`. */
export function createConsoleLogger(options: ConsoleLoggerOptions = {}): Logger {
  const level = options.level ?? resolveLevel();
  const tag = options.tag;
  const logger = {
    level,
    withTag(child: string): Logger {
      return createConsoleLogger({ level, tag: tag ? `${tag}:${child}` : child });
    },
  } as Logger;
  for (const method of LOG_METHODS) {
    (logger as unknown as Record<LogMethodName, (...args: unknown[]) => void>)[method] = (...args: unknown[]): void => {
      if (METHOD_LEVEL[method] > level) return;
      const write = console[CONSOLE_METHOD[method]];
      if (tag) write(`${tag}:`, ...args);
      else write(...args);
    };
  }
  return logger;
}
