/**
 * The build-time Next.js config wrapper.
 */

import type { ConsolaOptions } from "consola/core";
import { CONFIG_ENV_VAR } from "./config.js";
import type { ReporterRef } from "./plugins.js";

/**
 * Options for {@link withLogger}. They cross the build → runtime boundary as
 * JSON, so they must be plain data: no functions, no class instances.
 */
export interface LoggerPluginOptions {
  /** Registered backend adapter (default: consola). */
  readonly backend?: string;
  /** Serialisable options for the backend adapter. */
  readonly backendOptions?: Record<string, unknown>;
  /** Consola options merged over the defaults (consola backend only). */
  readonly consola?: Partial<ConsolaOptions>;
  /** A preset registered at runtime with `definePreset()`. */
  readonly preset?: string;
  /** Reporters to attach: factory names or `{ name, options }` specs. */
  readonly reporters?: readonly ReporterRef[];
}

/** A Next.js config function (`(phase, { defaultConfig }) => config`). */
export type NextConfigFunction<C> = (phase: string, context: { defaultConfig: C }) => C | Promise<C>;

/**
 * Wraps a Next.js config (object or config function) so the logger options
 * reach the runtime:
 *
 * ```ts
 * // next.config.ts
 * import { withLogger } from "@vsfedorenko/next-logger";
 * export default withLogger({ consola: { level: 4 } })({
 *   // ...your next config
 * });
 * ```
 *
 * The options are serialised into `env.NEXT_LOGGER_CONFIG`. `env` is a
 * validated Next.js key, inlined at build time under webpack and Turbopack
 * alike, so there is no "Unrecognized key" warning and no file to read at
 * runtime; {@link init} reads it back.
 *
 * @throws TypeError when `options` holds something JSON can't carry (a
 * function, a consola instance, a class instance), instead of silently
 * dropping it.
 */
export function withLogger(options: LoggerPluginOptions = {}) {
  assertSerialisable(options, "options");
  const serialised = JSON.stringify(options);

  const inject = <C extends object>(config: C): C => {
    const env = (config as { env?: Record<string, string> }).env ?? {};
    return { ...config, env: { ...env, [CONFIG_ENV_VAR]: serialised } } as C;
  };

  function wrap<C extends object>(nextConfig: NextConfigFunction<C>): NextConfigFunction<C>;
  function wrap<C extends object>(nextConfig: C): C;
  function wrap<C extends object>(nextConfig: C | NextConfigFunction<C>): C | NextConfigFunction<C> {
    if (typeof nextConfig === "function") {
      return async (phase, context) => inject(await nextConfig(phase, context));
    }
    return inject(nextConfig);
  }
  return wrap;
}

function assertSerialisable(value: unknown, path: string): void {
  if (value === null) return;
  switch (typeof value) {
    case "string":
    case "number":
    case "boolean":
    case "undefined":
      return;
    case "object": {
      if (Array.isArray(value)) {
        value.forEach((v, i) => assertSerialisable(v, `${path}[${i}]`));
        return;
      }
      const proto: unknown = Object.getPrototypeOf(value);
      if (proto === Object.prototype || proto === null) {
        for (const [k, v] of Object.entries(value)) assertSerialisable(v, `${path}.${k}`);
        return;
      }
      break;
    }
  }
  throw new TypeError(
    `@vsfedorenko/next-logger: withLogger() ${path} is not serialisable ` +
      `(${describe(value)}). Config travels to the runtime as JSON — register ` +
      "live objects (reporters, backends) in instrumentation.ts with " +
      "defineReporter() / defineBackend() and reference them by name.",
  );
}

function describe(value: unknown): string {
  if (typeof value === "function") return "a function";
  if (typeof value === "object" && value !== null) {
    return `an instance of ${value.constructor?.name ?? "an unknown class"}`;
  }
  return typeof value;
}
