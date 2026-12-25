/**
 * The winston backend: logs through a winston logger.
 *
 * Importing this module registers the backend as `"winston"`:
 *
 * ```ts
 * // instrumentation.ts
 * import winston from "winston";
 * import "@vsfedorenko/next-logger/backends/winston";
 * winston.loggers.add("app", { transports: [new winston.transports.Console()] });
 * ```
 * ```ts
 * // next.config.ts
 * withLogger({ backend: "winston", backendOptions: { logger: "app" } })
 * ```
 *
 * The winston logger is resolved from `backendOptions`, in order:
 *
 * 1. `logger: "<id>"` — a logger from `winston.loggers` (the usual way, since
 *    transports and formats are live objects that JSON config can't carry);
 * 2. any of `transports` / `format` / `silent` — `winston.createLogger(options)`;
 * 3. otherwise the container's `"default"` logger, or the default logger set
 *    up with `winston.configure()`.
 *
 * `backendOptions.level` (a winston level name) overrides the logger's level.
 */

import { defineBackend, hasBackend, type BackendAdapter, type Logger } from "../core/backend.js";
import { LOG_METHODS, type LogMethodName } from "../core/logger.js";
import { requirePeerSync } from "./peer-require.js";

type WinstonLevel = "error" | "warn" | "info" | "debug" | "verbose";

/** The subset of a winston logger this adapter uses. */
export interface WinstonLogger {
  level: string;
  error(...args: unknown[]): void;
  warn(...args: unknown[]): void;
  info(...args: unknown[]): void;
  debug(...args: unknown[]): void;
  verbose(...args: unknown[]): void;
  child(options: Record<string, unknown>): WinstonLogger;
}

interface WinstonModule {
  createLogger(options?: Record<string, unknown>): WinstonLogger;
  loggers?: { get?(id: string): WinstonLogger | undefined; has?(id: string): boolean };
  log?: unknown;
}

const METHOD_TO_WINSTON: Readonly<Record<LogMethodName, WinstonLevel>> = {
  trace: "verbose",
  debug: "debug",
  info: "info",
  warn: "warn",
  error: "error",
  fatal: "error",
  log: "info",
};

const WINSTON_TO_LEVEL: Readonly<Record<string, number>> = {
  error: 0,
  warn: 1,
  info: 3,
  http: 3,
  debug: 4,
  verbose: 5,
  silly: 5,
};

/** Maps a winston level label to consola's numeric level (unknown → 3). */
export function winstonLabelToConsola(label: string): number {
  return WINSTON_TO_LEVEL[label] ?? 3;
}

/** Adapts a winston logger to the {@link Logger} interface. */
export function wrapWinston(winston: WinstonLogger): Logger {
  const logger = {
    get level(): number {
      return winstonLabelToConsola(winston.level);
    },
    withTag(tag: string): Logger {
      return wrapWinston(winston.child({ tag }));
    },
  } as Logger;
  for (const method of LOG_METHODS) {
    const level = METHOD_TO_WINSTON[method];
    (logger as unknown as Record<LogMethodName, (...args: unknown[]) => void>)[method] = (
      ...args: unknown[]
    ): void => {
      winston[level](...args);
    };
  }
  return logger;
}

function isWinstonLogger(value: unknown): value is WinstonLogger {
  return (
    (typeof value === "object" || typeof value === "function") &&
    value !== null &&
    typeof (value as Record<string, unknown>).info === "function"
  );
}

/**
 * `winston.loggers.get(id)` CREATES a bare logger for an unknown id, so ask
 * `has(id)` first (when the container has it) to tell "missing" from "found".
 */
function containerLogger(winston: WinstonModule, id: string): WinstonLogger | undefined {
  const container = winston.loggers;
  if (!container?.get) return undefined;
  if (container.has && !container.has(id)) return undefined;
  return container.get(id);
}

function resolveLogger(winston: WinstonModule, options: Record<string, unknown>): WinstonLogger {
  if (typeof options.logger === "string") {
    const id = options.logger;
    const found = containerLogger(winston, id);
    if (!isWinstonLogger(found)) {
      throw new Error(
        `@vsfedorenko/next-logger: backend "winston" option logger="${id}" ` +
          "does not exist in winston.loggers. Create it before init(): " +
          `winston.loggers.add("${id}", { transports: [...] }).`,
      );
    }
    return found;
  }
  if ("transports" in options || "format" in options || "silent" in options) {
    return winston.createLogger(options);
  }
  const fallback = [containerLogger(winston, "default"), winston.log].find(isWinstonLogger);
  if (!fallback) {
    throw new Error(
      '@vsfedorenko/next-logger: backend "winston" could not resolve a ' +
        "winston logger. Pass backendOptions.logger (a winston.loggers id), " +
        "or create the container logger / winston.configure() before init().",
    );
  }
  return fallback;
}

/**
 * Returns the winston {@link BackendAdapter}. `load` replaces the
 * `require("winston")` (tests, bundlers that need an explicit import).
 */
export function createWinstonBackend(
  load: () => unknown = () => require("winston"),
): BackendAdapter {
  return (options) => {
    const winston = requirePeerSync("winston", "winston", () => load() as WinstonModule);
    const instance = resolveLogger(winston, options);
    if (typeof options.level === "string") instance.level = options.level;
    return wrapWinston(instance);
  };
}

/** Registers the winston backend as `"winston"`. Safe to call repeatedly. */
export function registerWinstonBackend(): void {
  defineBackend("winston", createWinstonBackend());
}

if (!hasBackend("winston")) registerWinstonBackend();
