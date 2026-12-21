/**
 * Browser entry (`@vsfedorenko/next-logger/browser`) for Client Components.
 *
 * A consola instance with the library defaults. Nothing is patched and no
 * server-only module is imported. The level comes from
 * `NEXT_PUBLIC_LOG_LEVEL` (inlined by Next.js at build time).
 *
 * ```tsx
 * "use client";
 * import { logger } from "@vsfedorenko/next-logger/browser";
 * logger.info("mounted");
 * ```
 */

import consola from "consola";
import { defaultConsolaOptions } from "./core/defaults.js";

/** The browser logger. */
export const logger = consola.create({ ...defaultConsolaOptions });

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
