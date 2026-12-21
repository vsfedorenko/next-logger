/**
 * Building the logger from the resolved config.
 */

import type { ConsolaInstance } from "consola";
import { getBackend } from "../core/backend.js";
import type { Logger } from "../core/logger.js";
import { createConsolaLogger } from "../backends/consola.js";
import { loadConfig, type ResolvedConfig } from "./config.js";
import { resolveReporters, type ReporterRef } from "./plugins.js";

/**
 * Builds the logger described by `NEXT_LOGGER_CONFIG` (see {@link loadConfig}),
 * or by `resolved` when given.
 *
 * - `backend` → the registered adapter builds it (an unknown name throws
 *   with the registered names listed). The built-in `"consola"` adapter
 *   applies the defaults and `LOG_FORMAT` like the default path does.
 * - `instance` → a live consola instance, used as-is.
 * - `options` → a consola instance from the merged options, with the JSON
 *   reporter when `LOG_FORMAT=json`.
 *
 * Reporters named in the config are then appended — to any logger that
 * accepts reporters (consola-based). Other backends bring their own
 * destinations, so the references are skipped there.
 */
export function buildLogger(resolved: ResolvedConfig = loadConfig()): Logger {
  let logger: Logger;
  switch (resolved.kind) {
    case "backend":
      logger = getBackend(resolved.backend)(resolved.options);
      break;
    case "instance":
      logger = resolved.instance as unknown as Logger;
      break;
    case "options":
      logger = createConsolaLogger(resolved.options) as unknown as Logger;
      break;
  }
  attachReporters(logger, resolved.reporters);
  return logger;
}

function attachReporters(logger: Logger, refs: readonly ReporterRef[] | undefined): void {
  if (!refs || refs.length === 0) return;
  const target = logger as Partial<Pick<ConsolaInstance, "addReporter">>;
  if (typeof target.addReporter !== "function") return;
  for (const reporter of resolveReporters(refs)) target.addReporter(reporter);
}
