/**
 * Request-scoped log context, on `AsyncLocalStorage`.
 *
 * ```ts
 * // app/api/orders/route.ts
 * export async function POST(req: Request) {
 *   return runWithLogContext({ route: "/api/orders", userId }, async () => {
 *     console.info("creating order"); // → carries { route, userId }
 *     ...
 *   });
 * }
 * ```
 *
 * After `init()`, everything routed from `console.*` and the output streams
 * carries the active context automatically. For a logger you call directly,
 * wrap it with {@link withLogContext}.
 *
 * The store is process-wide, so a context opened in one bundle (middleware)
 * is visible in another (a route handler) even when Turbopack loads this
 * package twice.
 */

import { AsyncLocalStorage } from "node:async_hooks";
import consola, { type ConsolaInstance, type ConsolaOptions } from "consola";
import { mergeConsolaOptions } from "../core/defaults.js";
import { globalSingleton } from "../core/global.js";
import { LOG_METHODS, mapLogger, type Logger, type LogMethodName } from "../core/logger.js";
import { attachFields } from "./metadata.js";

/** Fields attached to every entry logged inside a {@link runWithLogContext} scope. */
export interface LogContext {
  requestId?: string;
  userId?: string;
  route?: string;
  [key: string]: unknown;
}

const storage = globalSingleton("log-context", () => new AsyncLocalStorage<LogContext>());

/**
 * Runs `fn` with `context` as the active log context (for everything it
 * awaits, too) and returns its result. Scopes nest: the inner one wins.
 */
export function runWithLogContext<T>(context: LogContext, fn: () => T): T {
  return storage.run(context, fn);
}

/** The active log context, or `null` outside any scope. */
export function getCurrentLogContext(): LogContext | null {
  return storage.getStore() ?? null;
}

/** The active context's fields, or `{}`. */
function activeFields(): Record<string, unknown> {
  return storage.getStore() ?? {};
}

/**
 * Returns a logger that attaches the active log context to every entry (merged
 * under the call's own object arguments, or appended), read at call time.
 */
export function withLogContext(logger: Logger): Logger {
  return mapLogger(logger, (_method, args, forward) => forward(attachFields(args, activeFields())));
}

/**
 * Creates a consola instance (library defaults merged with `options`) that
 * appends the active log context to every entry. Children from `withTag`
 * keep the behaviour.
 */
export function createRequestLogger(options?: Partial<ConsolaOptions>): ConsolaInstance {
  return contextualise(consola.create(mergeConsolaOptions(options)));
}

function contextualise(instance: ConsolaInstance): ConsolaInstance {
  const methods = instance as unknown as Record<LogMethodName, (...args: unknown[]) => void>;
  for (const method of LOG_METHODS) {
    const original = methods[method].bind(instance);
    methods[method] = (...args: unknown[]): void => {
      const context = activeFields();
      if (Object.keys(context).length === 0) original(...args);
      else original(...args, { ...context });
    };
  }
  const withTag = instance.withTag.bind(instance);
  instance.withTag = (tag: string) => contextualise(withTag(tag));
  return instance;
}
