/**
 * Runtime setup: build the logger and route the process' output through it.
 */

import { buildLogger } from "./config/logger.js";
import { globalSingleton } from "./core/global.js";
import { createConsoleLogger } from "./core/console-logger.js";
import { mapLogger, type Logger } from "./core/logger.js";
import { isEdgeRuntime } from "./core/runtime.js";
import { attachFields, resolveMetadataFromEnv } from "./features/metadata.js";
import { getCurrentLogContext } from "./features/request-scoped.js";
import { captureStreams, releaseStreams } from "./patches/capture.js";
import { patchConsole, unpatchConsole } from "./patches/console.js";
import { flushReporters } from "./reporters/batching.js";

// The default backend is always registered. Others (pino, winston) register
// when their subpath is imported, keeping optional peers out of this bundle.
import "./backends/consola.js";

export type { ConsolaInstance } from "consola/core";

/** Options for {@link init}. */
export interface InitOptions {
  /**
   * Route `console.{log,info,debug,warn,error}` through the logger (default
   * `true`). Keeps the exact level of each console call.
   */
  readonly console?: boolean;
  /**
   * Route raw writes to `process.stdout` / `process.stderr` through the logger
   * (default `true`). Catches output that bypasses `console`.
   */
  readonly streams?: boolean;
}

interface RuntimeState {
  logger?: Logger;
  /** The console logger handed out in the Edge Runtime. */
  edge?: Logger;
}

const runtime = globalSingleton<RuntimeState>("runtime", () => ({}));

/**
 * Initialises the logger. Call it once from `instrumentation.ts`:
 *
 * ```ts
 * export async function register() {
 *   if (process.env.NEXT_RUNTIME === "nodejs") {
 *     const { init } = await import("@vsfedorenko/next-logger");
 *     init();
 *   }
 * }
 * ```
 *
 * It builds the logger from the config {@link withLogger} put in
 * `NEXT_LOGGER_CONFIG`, then routes `console.*` and the output streams through
 * it. Routed entries carry the `LOG_METADATA` fields and the active
 * request context (`runWithLogContext`, `correlationMiddleware`).
 *
 * Idempotent across the whole process — a second call, an HMR re-run, or a
 * second copy of the package returns the logger built first.
 */
export function init(options: InitOptions = {}): Logger {
  if (runtime.logger) return runtime.logger;
  // No instrumentation hook, streams or console patch in the Edge Runtime:
  // log through its console, which Next.js forwards to the server.
  if (isEdgeRuntime()) return edgeLogger();

  const logger = buildLogger();
  runtime.logger = logger;

  const routed = enrich(logger, resolveMetadataFromEnv());
  if (options.streams !== false) captureStreams(routed);
  if (options.console !== false) patchConsole(routed);
  return logger;
}

/**
 * The logger built by {@link init}. With the default consola backend it is a
 * `ConsolaInstance` (narrow with `as ConsolaInstance` to reach `addReporter`).
 *
 * In the Edge Runtime (middleware on Next 15, `runtime = "edge"` routes),
 * where `init()` can't run, it returns a logger that writes through
 * `console`.
 *
 * @throws When {@link init} has not run (outside the Edge Runtime).
 */
export function getLogger(): Logger {
  if (!runtime.logger) {
    if (isEdgeRuntime()) return edgeLogger();
    throw new Error("@vsfedorenko/next-logger: call init() before getLogger().");
  }
  return runtime.logger;
}

/**
 * Undoes {@link init}: restores `console` and the output streams, flushes the
 * batching reporters (Datadog, OTLP) and forgets the logger, so `init()` can
 * run again. Call it on graceful shutdown to send the last batch.
 */
export async function shutdown(): Promise<void> {
  unpatchConsole();
  releaseStreams();
  runtime.logger = undefined;
  await flushReporters();
}

/** The Edge Runtime's logger: one per isolate, through `console`. */
function edgeLogger(): Logger {
  runtime.edge ??= createConsoleLogger();
  return runtime.edge;
}

/** Attaches the deployment metadata and the active request context to every entry. */
function enrich(logger: Logger, metadata: Record<string, unknown>): Logger {
  const hasMetadata = Object.keys(metadata).length > 0;
  return mapLogger(logger, (_method, args, forward) => {
    const context = getCurrentLogContext();
    const hasContext = context !== null && Object.keys(context).length > 0;
    if (!hasMetadata && !hasContext) {
      forward(args);
      return;
    }
    forward(attachFields(args, hasContext ? { ...metadata, ...context } : metadata));
  });
}
