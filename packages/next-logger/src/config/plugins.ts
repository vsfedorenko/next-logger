/**
 * Plugins: named reporter factories and config presets.
 *
 * Config reaches the runtime as JSON, so it can only *name* behaviour.
 * Behaviour itself is registered at runtime, in `instrumentation.ts`:
 *
 * ```ts
 * // instrumentation.ts
 * import { defineReporter, definePreset } from "@vsfedorenko/next-logger";
 * import { createDatadogLogsReporter } from "@vsfedorenko/next-logger/reporters/datadog";
 *
 * defineReporter("datadog", (options) => createDatadogLogsReporter(options));
 * definePreset("production", { reporters: ["json", { name: "datadog", options: { service: "web" } }] });
 * ```
 *
 * ```ts
 * // next.config.ts
 * export default withLogger({ preset: "production" })({});
 * ```
 *
 * Unknown names fail at `init()` with the registered names listed.
 */

import type { ConsolaReporter } from "consola/core";
import { createRegistry } from "../core/registry.js";
import { createJsonReporter } from "../reporters/json.js";

/**
 * Builds a consola reporter from serialisable options. The options come from
 * JSON config: treat them as untrusted plain data.
 */
export type ReporterFactory = (options: Record<string, unknown>) => ConsolaReporter;

/** A reporter reference: a registered factory name plus its options. */
export interface ReporterSpec {
  /** A name registered with {@link defineReporter}. */
  readonly name: string;
  /** Serialisable options passed to the factory. */
  readonly options?: Record<string, unknown>;
}

/** A {@link ReporterSpec}, or a bare factory name (shorthand for `{ name }`). */
export type ReporterRef = ReporterSpec | string;

/** A named, serialisable bundle of logger config. */
export interface LoggerPreset {
  /** Registered backend adapter (default: consola). */
  readonly backend?: string;
  /** Serialisable options for the backend adapter. */
  readonly backendOptions?: Record<string, unknown>;
  /** Consola options (consola backend only). */
  readonly consola?: Record<string, unknown>;
  /** Reporters to attach. */
  readonly reporters?: readonly ReporterRef[];
}

const reporters = createRegistry<ReporterFactory>({
  kind: "reporter",
  paramLabel: "factory",
  valueKind: "a factory function",
  valueDetail:
    "The factory is called with reporter options and must return a consola reporter.",
  article: "a custom reporter",
  isValidValue: (factory) => typeof factory === "function",
});

const presets = createRegistry<LoggerPreset>({
  kind: "preset",
  paramLabel: "preset",
  valueKind: "a preset object",
  valueDetail: "A preset carries backend / backendOptions / reporters fields.",
  article: "a custom preset",
  isValidValue: (preset) => typeof preset === "object" && preset !== null,
});

/** Registers a reporter factory as `name`, replacing any previous one. */
export function defineReporter(name: string, factory: ReporterFactory): void {
  reporters.define(name, factory);
}

/** Returns the factory registered as `name`; throws listing the known names. */
export function getReporter(name: string): ReporterFactory {
  return reporters.get(name);
}

/** True when a reporter factory is registered as `name`. */
export function hasReporter(name: string): boolean {
  return reporters.has(name);
}

/** Removes the factory registered as `name`; returns whether one existed. */
export function removeReporter(name: string): boolean {
  return reporters.remove(name);
}

/** Registers a preset as `name`, replacing any previous one. */
export function definePreset(name: string, preset: LoggerPreset): void {
  presets.define(name, preset);
}

/** Returns the preset registered as `name`; throws listing the known names. */
export function getPreset(name: string): LoggerPreset {
  return presets.get(name);
}

/** True when a preset is registered as `name`. */
export function hasPreset(name: string): boolean {
  return presets.has(name);
}

/** Removes the preset registered as `name`; returns whether one existed. */
export function removePreset(name: string): boolean {
  return presets.remove(name);
}

/**
 * Builds live reporters from references. Throws on an unknown name or a
 * malformed entry, so a typo fails at `init()` instead of dropping logs.
 */
export function resolveReporters(refs: readonly ReporterRef[] | undefined): ConsolaReporter[] {
  if (!refs) return [];
  return refs.map((ref) => {
    const spec = normaliseRef(ref);
    return getReporter(spec.name)(spec.options ?? {});
  });
}

function normaliseRef(ref: ReporterRef): ReporterSpec {
  if (typeof ref === "string") return { name: ref };
  if (ref && typeof ref === "object" && typeof ref.name === "string") return ref;
  throw new TypeError(
    `@vsfedorenko/next-logger: invalid reporter entry ${JSON.stringify(ref) ?? String(ref)} — ` +
      "use a factory name string or { name, options }.",
  );
}

// The JSON reporter has no optional peers, so it is always available by name.
// Network reporters live on their own subpaths and register on request.
if (!hasReporter("json")) defineReporter("json", () => createJsonReporter());
