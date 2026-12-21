/**
 * The define / get / has / remove registry shared by backends, reporter
 * factories and presets.
 *
 * Registries are process-wide (see {@link globalSingleton}): a backend
 * registered from `instrumentation.ts` must be visible to `init()` even when
 * Turbopack evaluates this package twice.
 */

import { globalSingleton } from "./global.js";

/** Configuration for {@link createRegistry}. */
export interface RegistryConfig<V> {
  /** `"backend"`, `"reporter"`, `"preset"` — forms `defineX` in messages. */
  kind: string;
  /** Name of the registered value in messages (`"adapter"`, `"factory"`). */
  paramLabel: string;
  /** Expected shape for the invalid-value error (`"an adapter function"`). */
  valueKind: string;
  /** Sentence appended to the invalid-value error. */
  valueDetail: string;
  /** Completes `Use defineX() to register …` in the unknown-name error. */
  article: string;
  /** Shape check for registered values. */
  isValidValue(value: V): boolean;
}

/** A named registry — see {@link createRegistry}. */
export interface Registry<V> {
  /** Registers `value` as `name`, replacing any previous value. */
  define(name: string, value: V): void;
  /** Returns the value registered as `name`; throws listing the known names. */
  get(name: string): V;
  /** True when `name` is registered. */
  has(name: string): boolean;
  /** Removes `name`; returns whether a value was registered. */
  remove(name: string): boolean;
  /** Registered names, in registration order. */
  names(): string[];
}

const PREFIX = "@vsfedorenko/next-logger";

export function createRegistry<V>(config: RegistryConfig<V>): Registry<V> {
  const values = globalSingleton(`registry/${config.kind}`, () => new Map<string, V>());
  const defineName = `define${config.kind.charAt(0).toUpperCase()}${config.kind.slice(1)}`;

  return {
    define(name, value) {
      if (typeof name !== "string" || name.length === 0) {
        throw new Error(
          `${PREFIX}: ${defineName}(name, ${config.paramLabel}) requires a non-empty string name.`,
        );
      }
      if (!config.isValidValue(value)) {
        throw new Error(
          `${PREFIX}: ${defineName}("${name}", ${config.paramLabel}) requires ` +
            `${config.valueKind}, got ${typeof value}. ${config.valueDetail}`,
        );
      }
      values.set(name, value);
    },
    get(name) {
      const value = values.get(name);
      if (value === undefined) {
        const known = [...values.keys()];
        throw new Error(
          `${PREFIX}: ${config.kind} "${name}" is not registered. ` +
            `Available: ${known.length > 0 ? known.join(", ") : "none"}. ` +
            `Use ${defineName}() to register ${config.article}.`,
        );
      }
      return value;
    },
    has: (name) => values.has(name),
    remove: (name) => values.delete(name),
    names: () => [...values.keys()],
  };
}
