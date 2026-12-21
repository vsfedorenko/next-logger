/**
 * Log levels.
 *
 * The library speaks consola's numeric convention everywhere — the backends
 * and reporters translate from it:
 *
 * | level | names                                  |
 * |-------|----------------------------------------|
 * | 0     | `fatal`, `error`                       |
 * | 1     | `warn`                                 |
 * | 2     | `log`                                  |
 * | 3     | `info`, `success`, `fail`, `ready`, …  |
 * | 4     | `debug`                                |
 * | 5     | `trace`, `verbose`                     |
 *
 * plus the sentinels `silent` (`-Infinity`) and `verbose` (`Infinity`).
 * Everything here is derived from consola's own `LogLevels` table, so it can
 * never drift from the library.
 */

import { LogLevels, type LogLevel, type LogType } from "consola/core";

/** Canonical names, most widely understood first: picked for shared levels. */
const PREFERRED_NAMES: readonly LogType[] = [
  "silent",
  "error",
  "warn",
  "log",
  "info",
  "debug",
  "trace",
  "verbose",
];

/**
 * Numeric level → canonical name (`0 → "error"`, `3 → "info"`, …). Where
 * several consola types share a level, the most widely understood name wins.
 */
export const LEVEL_TO_NAME: Readonly<Record<number, LogType>> = (() => {
  const table: Record<number, LogType> = {};
  for (const name of PREFERRED_NAMES) {
    const level = LogLevels[name];
    if (!(level in table)) table[level] = name;
  }
  for (const [name, level] of Object.entries(LogLevels) as [LogType, number][]) {
    if (!(level in table)) table[level] = name;
  }
  return table;
})();

/**
 * Clamps an arbitrary number to consola's finite level range `[0, 5]`.
 *
 * `-Infinity` (silent) collapses to `0`, `Infinity` (verbose) to `5`, and a
 * fraction rounds down — `LOG_LEVEL=999` means "everything", not an unbounded
 * value reporters would have to guard against.
 */
export function clampLevel(level: number): LogLevel {
  if (!(level > 0)) return 0; // also catches NaN
  if (level >= 5) return 5;
  return Math.floor(level) as LogLevel;
}

/**
 * Parses a level given as a number (`"4"`) or a consola type name
 * (`"debug"`, case-insensitive). Numbers are clamped to `[0, 5]`; named levels
 * keep consola's value, so `"silent"` stays `-Infinity`. Returns `undefined`
 * for empty or unknown input.
 */
export function parseLevel(raw: string | undefined): LogLevel | undefined {
  if (raw === undefined) return undefined;
  const value = raw.trim();
  if (value === "") return undefined;
  const numeric = Number(value);
  if (!Number.isNaN(numeric)) return clampLevel(numeric);
  const named = (LogLevels as Record<string, number>)[value.toLowerCase()];
  return named === undefined ? undefined : (named as LogLevel);
}

/** Canonical name of a numeric level (`"info"` for anything unknown). */
export function levelName(level: number): LogType {
  return LEVEL_TO_NAME[level] ?? LEVEL_TO_NAME[clampLevel(level)] ?? "info";
}
