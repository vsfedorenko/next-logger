/**
 * Environment-driven defaults.
 *
 * Every `process.env` access in this file is a LITERAL property access on
 * purpose: Next.js inlines `process.env.NEXT_PUBLIC_*` (and keys declared in
 * `next.config` `env`) at build time only for literal references. A computed
 * `process.env[name]` would read `undefined` in a client bundle.
 */

import type { LogLevel } from "consola/core";
import { parseLevel } from "./levels.js";

/** Default level when neither `LOG_LEVEL` nor `NEXT_PUBLIC_LOG_LEVEL` is set. */
export const DEFAULT_LEVEL: LogLevel = 3;

/**
 * Supported server-side output formats.
 *
 * - `text` — consola's pretty reporter (coloured in a TTY).
 * - `json` — newline-delimited JSON on stdout (errors and warnings on stderr).
 */
export type LogFormat = "text" | "json";

/**
 * Resolves the level from the environment: `LOG_LEVEL`, then
 * `NEXT_PUBLIC_LOG_LEVEL` (numeric or named), then `3` (info). An unparseable
 * value is skipped rather than fatal.
 */
export function resolveLevel(): LogLevel {
  return (
    parseLevel(env().LOG_LEVEL) ??
    parseLevel(env().NEXT_PUBLIC_LOG_LEVEL) ??
    DEFAULT_LEVEL
  );
}

/**
 * Resolves the output format: `LOG_FORMAT`, then `NEXT_PUBLIC_LOG_FORMAT`,
 * then `text`. Only `json` (case-insensitive) selects JSON.
 */
export function resolveFormat(): LogFormat {
  const raw = env().LOG_FORMAT || env().NEXT_PUBLIC_LOG_FORMAT;
  return raw?.trim().toLowerCase() === "json" ? "json" : "text";
}

interface LoggerEnv {
  LOG_LEVEL?: string;
  NEXT_PUBLIC_LOG_LEVEL?: string;
  LOG_FORMAT?: string;
  NEXT_PUBLIC_LOG_FORMAT?: string;
}

/**
 * The env bag, read with literal keys so bundlers can inline them. Falls back
 * to an empty object where `process` is not defined (some browser bundles).
 */
function env(): LoggerEnv {
  if (typeof process === "undefined" || !process.env) return {};
  return {
    LOG_LEVEL: process.env.LOG_LEVEL,
    NEXT_PUBLIC_LOG_LEVEL: process.env.NEXT_PUBLIC_LOG_LEVEL,
    LOG_FORMAT: process.env.LOG_FORMAT,
    NEXT_PUBLIC_LOG_FORMAT: process.env.NEXT_PUBLIC_LOG_FORMAT,
  };
}
