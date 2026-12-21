/**
 * Default consola options, shared by the server and browser entries.
 */

import type { ConsolaOptions } from "consola/core";
import { resolveLevel } from "./env.js";

export { clampLevel, LEVEL_TO_NAME } from "./levels.js";
export { resolveFormat, type LogFormat } from "./env.js";

/**
 * Default consola options.
 *
 * `level` is a getter: it re-reads `LOG_LEVEL` / `NEXT_PUBLIC_LOG_LEVEL` on
 * every access, so a spread (`{ ...defaultConsolaOptions }`) or
 * `consola.create(defaultConsolaOptions)` picks up the environment as it is
 * when the logger is built, not when this module was first imported.
 *
 * `colors` is intentionally absent: consola detects TTY and `CI` itself.
 */
export const defaultConsolaOptions: Readonly<Partial<ConsolaOptions>> = Object.freeze(
  Object.defineProperties(
    {},
    {
      level: { enumerable: true, get: resolveLevel },
      formatOptions: {
        enumerable: true,
        get: () => ({ date: true, compact: false }),
      },
    },
  ) as Partial<ConsolaOptions>,
);

/** Merges consola options over the defaults (`formatOptions` one level deep). */
export function mergeConsolaOptions(
  extra: Partial<ConsolaOptions> | undefined,
): Partial<ConsolaOptions> {
  const defaults = { ...defaultConsolaOptions };
  if (!extra) return defaults;
  return {
    ...defaults,
    ...extra,
    formatOptions: { ...defaults.formatOptions, ...extra.formatOptions },
  };
}
