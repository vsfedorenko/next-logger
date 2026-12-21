/**
 * Process-wide singletons.
 *
 * Next.js can evaluate this package more than once in one process: Turbopack
 * bundles `instrumentation.ts`, route handlers and middleware separately, and
 * HMR re-runs instrumentation on every edit. State that must be shared across
 * those copies (the active logger, the console patch, the stream capture, the
 * request-context store, the reentrancy guard) therefore lives on
 * `globalThis` under a `Symbol.for` key instead of in module scope.
 */

const PREFIX = "@vsfedorenko/next-logger/";

/**
 * Returns the process-wide value stored under `name`, creating it with
 * `create` on first access.
 */
export function globalSingleton<T>(name: string, create: () => T): T {
  const key = Symbol.for(PREFIX + name);
  const g = globalThis as unknown as Record<symbol, T | undefined>;
  let value = g[key];
  if (value === undefined) {
    value = create();
    g[key] = value;
  }
  return value;
}
