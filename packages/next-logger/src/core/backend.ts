/**
 * Backend registry.
 *
 * A {@link BackendAdapter} builds a {@link Logger} from serialisable options.
 * Adapters register under a name (`defineBackend`) so the JSON config that
 * crosses the build → runtime boundary can select one by name
 * (`withLogger({ backend: "pino" })`).
 */

import type { Logger } from "./logger.js";
import { createRegistry } from "./registry.js";

export type { Logger } from "./logger.js";

/**
 * A factory that creates a {@link Logger} from serialisable options. The
 * options come from JSON config, so treat them as untrusted plain data.
 */
export type BackendAdapter = (options: Record<string, unknown>) => Logger;

const backends = createRegistry<BackendAdapter>({
  kind: "backend",
  paramLabel: "adapter",
  valueKind: "an adapter function",
  valueDetail:
    "The adapter is called with backendOptions and must return a Logger instance.",
  article: "a custom backend",
  isValidValue: (adapter) => typeof adapter === "function",
});

/**
 * Registers a backend adapter under `name`, replacing any previous one.
 *
 * @throws When `name` is not a non-empty string or `adapter` is not a
 * function, so a wrong-shaped registration fails where it is made.
 */
export function defineBackend(name: string, adapter: BackendAdapter): void {
  backends.define(name, adapter);
}

/** Returns the adapter registered as `name`; throws listing the known names. */
export function getBackend(name: string): BackendAdapter {
  return backends.get(name);
}

/** True when a backend is registered as `name`. */
export function hasBackend(name: string): boolean {
  return backends.has(name);
}

/** Removes the backend registered as `name`; returns whether one existed. */
export function removeBackend(name: string): boolean {
  return backends.remove(name);
}
