/**
 * Browser entry (`@vsfedorenko/next-logger/browser`) for Client Components.
 *
 * A consola instance with the library defaults. Nothing is patched and no
 * server-only module is imported. The level comes from
 * `NEXT_PUBLIC_LOG_LEVEL` (inlined by Next.js at build time).
 *
 * In the Edge Runtime the logger writes plain `console` calls (`[tag]`
 * first) instead of the browser's CSS-styled ones.
 *
 * ```tsx
 * "use client";
 * import { logger } from "@vsfedorenko/next-logger/browser";
 * logger.info("mounted");
 * ```
 */

import consola, { type ConsolaReporter } from "consola";
import { defaultConsolaOptions } from "./core/defaults.js";
import { isEdgeRuntime } from "./core/runtime.js";

/** Plain `console` output, for the Edge Runtime. @internal */
export const plainConsoleReporter: ConsolaReporter = {
  log(logObj) {
    const args = logObj.message === undefined ? [...logObj.args] : [logObj.message, ...logObj.args];
    if (logObj.tag) args.unshift(`[${logObj.tag}]`);
    const level = logObj.level;
    const write = level <= 0 ? console.error : level === 1 ? console.warn : level === 2 ? console.log : level === 3 ? console.info : console.debug;
    write(...args);
  },
};

/** The browser logger. */
export const logger = consola.create({
  ...defaultConsolaOptions,
  ...(isEdgeRuntime() && { reporters: [plainConsoleReporter] }),
});

export { defaultConsolaOptions } from "./core/defaults.js";
export { isEmptyMessage, skipEmpty } from "./patches/util.js";
export type { LogFunction, NextLogFn } from "./core/types.js";
export type {
  ConsolaInstance,
  ConsolaOptions,
  FormatOptions,
  LogLevel,
  LogObject,
  LogType,
} from "consola/core";
