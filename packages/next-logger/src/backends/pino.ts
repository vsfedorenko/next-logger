/**
 * The pino backend: logs through a pino instance.
 *
 * Importing this module registers the backend as `"pino"`:
 *
 * ```ts
 * // instrumentation.ts
 * import "@vsfedorenko/next-logger/backends/pino";
 * ```
 * ```ts
 * // next.config.ts
 * withLogger({ backend: "pino", backendOptions: { name: "web", level: "debug" } })
 * ```
 *
 * Console-style arguments are mapped onto pino's `(mergingObject, msg)`
 * call: plain-object arguments are merged into the record, the first `Error`
 * becomes `err` (pino's standard error serializer), any further non-plain
 * values land in `args`, and the primitives form `msg`.
 */

import { defineBackend, hasBackend, type BackendAdapter, type Logger } from "../core/backend.js";
import { LOG_METHODS, type LogMethodName } from "../core/logger.js";
import { isPlainObject, toRecord } from "../core/record.js";
import { requirePeerSync } from "./peer-require.js";

/** pino level names. */
export type PinoLevel = "fatal" | "error" | "warn" | "info" | "debug" | "trace";

/** The subset of a pino logger this adapter uses. */
export interface PinoLogger {
  level: string;
  fatal(obj: Record<string, unknown>, msg?: string): void;
  error(obj: Record<string, unknown>, msg?: string): void;
  warn(obj: Record<string, unknown>, msg?: string): void;
  info(obj: Record<string, unknown>, msg?: string): void;
  debug(obj: Record<string, unknown>, msg?: string): void;
  trace(obj: Record<string, unknown>, msg?: string): void;
  child(bindings: Record<string, unknown>): PinoLogger;
}

type PinoFactory = (options?: Record<string, unknown>) => PinoLogger;

const METHOD_TO_PINO: Readonly<Record<LogMethodName, PinoLevel>> = {
  trace: "trace",
  debug: "debug",
  info: "info",
  warn: "warn",
  error: "error",
  fatal: "fatal",
  log: "info", // pino has no `log` level
};

const PINO_TO_LEVEL: Readonly<Record<string, number>> = {
  fatal: 0,
  error: 0,
  warn: 1,
  info: 3,
  debug: 4,
  trace: 5,
};

/** Maps a pino level label to consola's numeric level (unknown → 3). */
export function pinoLabelToConsola(label: string): number {
  return PINO_TO_LEVEL[label] ?? 3;
}

/**
 * Maps console-style arguments to pino's `(mergingObject, msg)` pair. See
 * the module docs for the rules.
 */
export function toPinoCall(args: readonly unknown[]): [Record<string, unknown>, string] {
  const { message, data } = toRecord(args);
  const merge: Record<string, unknown> = {};
  const rest: unknown[] = [];
  for (const value of data) {
    if (value instanceof Error && !("err" in merge)) merge.err = value;
    else if (isPlainObject(value)) Object.assign(merge, value);
    else rest.push(value);
  }
  if (rest.length > 0) merge.args = rest;
  return [merge, message];
}

/** Adapts a pino instance to the {@link Logger} interface. */
export function wrapPino(pino: PinoLogger): Logger {
  const logger = {
    get level(): number {
      return pinoLabelToConsola(pino.level);
    },
    withTag(tag: string): Logger {
      return wrapPino(pino.child({ tag }));
    },
  } as Logger;
  for (const method of LOG_METHODS) {
    const level = METHOD_TO_PINO[method];
    (logger as unknown as Record<LogMethodName, (...args: unknown[]) => void>)[method] = (
      ...args: unknown[]
    ): void => {
      const [merge, msg] = toPinoCall(args);
      pino[level](merge, msg);
    };
  }
  return logger;
}

/**
 * Returns the pino {@link BackendAdapter}: `pino(backendOptions)`, wrapped.
 * `load` replaces the `require("pino")` (tests, bundlers that need an
 * explicit import).
 */
export function createPinoBackend(load: () => unknown = () => require("pino")): BackendAdapter {
  return (options) => {
    const loaded = requirePeerSync("pino", "pino", load) as PinoFactory | { default: PinoFactory };
    const pino = typeof loaded === "function" ? loaded : loaded.default;
    return wrapPino(pino(options));
  };
}

/** Registers the pino backend as `"pino"`. Safe to call repeatedly. */
export function registerPinoBackend(): void {
  defineBackend("pino", createPinoBackend());
}

if (!hasBackend("pino")) registerPinoBackend();
