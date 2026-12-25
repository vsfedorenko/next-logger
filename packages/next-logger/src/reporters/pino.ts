/**
 * The pino reporter: forwards every consola log entry to a pino logger —
 * for teams that keep consola's API but ship pino's output.
 *
 * ```ts
 * import { createPinoReporter } from "@vsfedorenko/next-logger/reporters/pino";
 * (getLogger() as ConsolaInstance).setReporters([createPinoReporter({ options: { name: "web" } })]);
 * ```
 *
 * Pass `logger` to reuse your own pino instance (entries are written
 * synchronously); otherwise `pino` is imported lazily and built from
 * `options` once per reporter. Without `pino` installed the reporter drops
 * entries silently.
 */

import type { LogObject } from "consola/core";
import type { Reporter } from "../core/reporter.js";
import { clampLevel } from "../core/levels.js";
import { lazyOptional } from "../core/optional.js";
import { splitLogArgs } from "../core/record.js";

/** pino level names. */
export type PinoLevel = "fatal" | "error" | "warn" | "info" | "debug" | "trace";

/** Consola level (index) → pino method. */
const LEVELS: readonly PinoLevel[] = ["error", "warn", "info", "info", "debug", "trace"];

/** The subset of a pino logger this reporter calls. */
export interface PinoLike {
  fatal?(obj: Record<string, unknown>, msg?: string): void;
  error(obj: Record<string, unknown>, msg?: string): void;
  warn(obj: Record<string, unknown>, msg?: string): void;
  info(obj: Record<string, unknown>, msg?: string): void;
  debug(obj: Record<string, unknown>, msg?: string): void;
  trace(obj: Record<string, unknown>, msg?: string): void;
}

/** Options passed to `pino()` when the reporter builds its own logger. */
export interface PinoOptions {
  name?: string;
  level?: string;
  [key: string]: unknown;
}

/** A log entry translated for pino. */
export interface PinoContext {
  level: PinoLevel;
  msg: string;
  tag: string;
  /** Object / error arguments keyed by position (`arg_0`, …). */
  args: Record<string, unknown>;
}

/** Options for {@link createPinoReporter}. */
export interface PinoReporterOptions {
  /** Options for the pino logger the reporter builds (ignored with `logger`). */
  options?: PinoOptions;
  /** An existing pino logger to write to. */
  logger?: PinoLike;
}

/** Translates a consola log object for pino. */
export function logObjectToPinoContext(logObj: LogObject): PinoContext {
  const { messageParts, structured } = splitLogArgs(logObj);
  return {
    level: logObj.type === "fatal" ? "fatal" : (LEVELS[clampLevel(logObj.level)] ?? "info"),
    msg: messageParts.join(" "),
    tag: logObj.tag ?? "",
    args: structured,
  };
}

const importPino = lazyOptional(
  () => import("pino") as Promise<{ default: (options?: PinoOptions) => PinoLike }>,
);

/** Creates the pino reporter — see the module docs. */
export function createPinoReporter(opts: PinoReporterOptions = {}): Reporter {
  let built: Promise<PinoLike | null> | undefined;
  const logger = (): Promise<PinoLike | null> =>
    (built ??= importPino().then((mod) => (mod ? mod.default(opts.options) : null)));

  return {
    log(logObj) {
      const ctx = logObjectToPinoContext(logObj);
      if (opts.logger) {
        write(opts.logger, ctx);
        return;
      }
      void logger().then((pino) => {
        if (pino) write(pino, ctx);
      });
    },
  };
}

function write(pino: PinoLike, ctx: PinoContext): void {
  const merge: Record<string, unknown> = { ...ctx.args };
  if (ctx.tag) merge.tag = ctx.tag;
  const method = (ctx.level === "fatal" ? (pino.fatal ?? pino.error) : pino[ctx.level]) as
    | ((obj: Record<string, unknown>, msg?: string) => void)
    | undefined;
  method?.call(pino, merge, ctx.msg);
}
