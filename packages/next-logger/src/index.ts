/**
 * # @vsfedorenko/next-logger
 *
 * One logging pipeline for a Next.js server: `console.*` calls, Next.js' own
 * output and raw writes to stdout/stderr all flow through a single,
 * level-controlled logger — consola by default, pino or winston on request —
 * with pluggable reporters (JSON, Sentry, Datadog, OpenTelemetry, …).
 *
 * ```ts
 * // next.config.ts
 * import { withLogger } from "@vsfedorenko/next-logger";
 * export default withLogger({ consola: { level: 4 } })({});
 * ```
 * ```ts
 * // instrumentation.ts
 * export async function register() {
 *   if (process.env.NEXT_RUNTIME === "nodejs") {
 *     const { init } = await import("@vsfedorenko/next-logger");
 *     init();
 *   }
 * }
 * ```
 *
 * @packageDocumentation
 */

// Runtime.
export { init, getLogger, shutdown } from "./init.js";
export type { InitOptions } from "./init.js";

// Build-time config.
export { withLogger } from "./config/withLogger.js";
export type { LoggerPluginOptions, NextConfigFunction } from "./config/withLogger.js";
export { buildLogger } from "./config/logger.js";
export { loadConfig, resolveLoggerConfig, CONFIG_ENV_VAR } from "./config/config.js";
export type { NextLoggerConfig, ResolvedConfig, ConsolaFactory } from "./config/config.js";

// The logger contract and backends.
export { defineBackend, getBackend, hasBackend, removeBackend } from "./core/backend.js";
export type { Logger, BackendAdapter } from "./core/backend.js";
export { mapLogger, LOG_METHODS } from "./core/logger.js";
export type { LogMethodName, ArgsTransform } from "./core/logger.js";
export { registerConsolaBackend } from "./backends/consola.js";
// The pino and winston backends live on their own subpaths
// (`/backends/pino`, `/backends/winston`) so their peers stay optional.

// Plugins: named reporter factories and presets.
export {
  defineReporter,
  getReporter,
  hasReporter,
  removeReporter,
  definePreset,
  getPreset,
  hasPreset,
  removePreset,
  resolveReporters,
} from "./config/plugins.js";
export type { ReporterFactory, ReporterSpec, ReporterRef, LoggerPreset } from "./config/plugins.js";

// Levels, formats, defaults.
export { defaultConsolaOptions, resolveFormat } from "./core/defaults.js";
export type { LogFormat } from "./core/defaults.js";
export { clampLevel, parseLevel, levelName } from "./core/levels.js";

// Reporters without optional peers. (Datadog, OTLP, Sentry and the pino
// bridge live on their own subpaths.)
export { createJsonReporter, logObjectToJson } from "./reporters/json.js";
export type { JsonStream } from "./reporters/json.js";
export type { Reporter } from "./core/reporter.js";
export {
  createRedactionReporter,
  DEFAULT_PATTERNS as REDACTION_DEFAULT_PATTERNS,
  DEFAULT_KEYS as REDACTION_DEFAULT_KEYS,
  DEFAULT_REPLACEMENT as REDACTION_DEFAULT_REPLACEMENT,
} from "./reporters/redaction.js";
export type { RedactionOptions } from "./reporters/redaction.js";
export { flushReporters } from "./reporters/batching.js";
export type { FlushableReporter, BatchingOptions } from "./reporters/batching.js";
export { serializeError, toJsonSafe } from "./core/record.js";
export type { SerializedError } from "./core/record.js";

// Request context, correlation IDs, metadata, sampling.
export {
  runWithLogContext,
  getCurrentLogContext,
  withLogContext,
  createRequestLogger,
} from "./features/request-scoped.js";
export type { LogContext } from "./features/request-scoped.js";
export {
  correlationMiddleware,
  getCorrelationId,
  getOrCreateCorrelationId,
  setCorrelationId,
  sanitiseCorrelationId,
  withCorrelationHeader,
  CORRELATION_HEADER,
  CORRELATION_CONTEXT_KEY,
} from "./features/correlation.js";
export type { CorrelationRequest } from "./features/correlation.js";
export { withMetadata, attachFields, resolveMetadataFromEnv, METADATA_ENV_VAR } from "./features/metadata.js";
export {
  createSamplingWrapper,
  resolveSampleRate,
  sampleLogger,
  DEFAULT_SAMPLE_RATE,
} from "./features/sampling.js";
export type { SampleOptions } from "./features/sampling.js";

// The console patch and the Next.js output classifier.
export { patchConsole, unpatchConsole, routeConsoleMethod, CONSOLE_METHODS } from "./patches/console.js";
export type { ConsoleMethodName } from "./patches/console.js";
export { isNextLog, classifyNextLine } from "./patches/next.js";
export type { NextLineInfo } from "./patches/next.js";
export { isEmptyMessage, skipEmpty } from "./patches/util.js";

// Shared types, and consola's for convenience (type-only).
export type { LogFunction, NextLogFn, NextLogModule } from "./core/types.js";
export type {
  ConsolaInstance,
  ConsolaOptions,
  ConsolaReporter,
  FormatOptions,
  InputLogObject,
  LogLevel,
  LogObject,
  LogType,
} from "consola/core";
