/**
 * Runtime config: reading what {@link withLogger} serialised at build time and
 * resolving it (presets, defaults) into something {@link buildLogger} can act
 * on.
 */

import type { ConsolaInstance, ConsolaOptions } from "consola/core";
import { defaultConsolaOptions, mergeConsolaOptions } from "../core/defaults.js";
import { internalWarn } from "../core/internal.js";
import { isPlainObject } from "../core/record.js";
import { getPreset, type ReporterRef } from "./plugins.js";


/** A factory building a consola instance from the library defaults. */
export type ConsolaFactory = (defaults: Partial<ConsolaOptions>) => ConsolaInstance;

/**
 * The logger config. {@link withLogger} serialises it into the
 * `NEXT_LOGGER_CONFIG` env var; {@link loadConfig} reads it back at runtime.
 *
 * Over JSON only plain data survives, so `consola` is an options object
 * there. The live-instance and factory forms are accepted when
 * {@link resolveLoggerConfig} is called directly.
 */
export interface NextLoggerConfig {
  /** Consola options merged over the defaults, or a live instance / factory. */
  consola?: ConsolaInstance | Partial<ConsolaOptions> | ConsolaFactory;
  /** Registered backend adapter to use (default: consola). */
  backend?: string;
  /** Serialisable options for the backend adapter. */
  backendOptions?: Record<string, unknown>;
  /**
   * A preset registered with `definePreset()`. Its fields apply under this
   * object's own keys (explicit keys win).
   */
  preset?: string;
  /** Reporter references: factory names or `{ name, options }` specs. */
  reporters?: readonly ReporterRef[];
}

/** The result of {@link resolveLoggerConfig}. */
export type ResolvedConfig =
  | {
      readonly kind: "instance";
      readonly instance: ConsolaInstance;
      readonly reporters?: readonly ReporterRef[];
    }
  | {
      readonly kind: "options";
      readonly options: Partial<ConsolaOptions>;
      readonly reporters?: readonly ReporterRef[];
    }
  | {
      readonly kind: "backend";
      readonly backend: string;
      readonly options: Record<string, unknown>;
      readonly reporters?: readonly ReporterRef[];
    };

/** The env var that carries the serialised {@link NextLoggerConfig}. */
export const CONFIG_ENV_VAR = "NEXT_LOGGER_CONFIG";

/** True for a live consola instance (as opposed to an options object). */
export function isConsolaInstance(value: unknown): value is ConsolaInstance {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as ConsolaInstance).withTag === "function" &&
    typeof (value as ConsolaInstance).log === "function"
  );
}

/**
 * Resolves a raw config. Pure apart from the preset registry lookup.
 *
 * 1. A `preset` is expanded first; the raw config's own keys win over it.
 * 2. `backend` set → `{ kind: "backend" }`.
 * 3. `consola` is a live instance or factory → `{ kind: "instance" }`.
 * 4. Otherwise → `{ kind: "options" }` with the options merged over the
 *    defaults (`formatOptions` merged one level deep).
 *
 * `reporters` is carried through unresolved; {@link buildLogger} resolves it.
 *
 * @throws On an unknown preset, so a typo fails loudly instead of silently
 * dropping the whole config.
 */
export function resolveLoggerConfig(raw: NextLoggerConfig | undefined): ResolvedConfig {
  const config = expandPreset(raw);
  const reporters = config.reporters ? { reporters: config.reporters } : {};

  if (config.backend) {
    return {
      kind: "backend",
      backend: config.backend,
      options: config.backendOptions ?? {},
      ...reporters,
    };
  }

  const consola = config.consola;
  if (typeof consola === "function") {
    return { kind: "instance", instance: consola({ ...defaultConsolaOptions }), ...reporters };
  }
  if (isConsolaInstance(consola)) {
    return { kind: "instance", instance: consola, ...reporters };
  }
  return { kind: "options", options: mergeConsolaOptions(consola), ...reporters };
}

/**
 * Reads the config {@link withLogger} delivered through `NEXT_LOGGER_CONFIG`.
 *
 * An absent variable means "defaults". Malformed JSON is reported once and
 * also falls back to defaults (a broken env must not crash the server), but a
 * config that parses and fails to resolve (an unknown preset) throws.
 *
 * The literal `process.env.NEXT_LOGGER_CONFIG` access is deliberate: Next.js
 * inlines `env` keys only for literal references.
 */
export function loadConfig(): ResolvedConfig {
  const json = process.env.NEXT_LOGGER_CONFIG;
  if (!json) return resolveLoggerConfig(undefined);
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    internalWarn(`${CONFIG_ENV_VAR} is not valid JSON; using the default config.`);
    return resolveLoggerConfig(undefined);
  }
  if (!isPlainObject(raw)) {
    internalWarn(`${CONFIG_ENV_VAR} must be a JSON object; using the default config.`);
    return resolveLoggerConfig(undefined);
  }
  return resolveLoggerConfig(raw as NextLoggerConfig);
}

function expandPreset(raw: NextLoggerConfig | undefined): NextLoggerConfig {
  if (!raw?.preset) return raw ?? {};
  const preset = getPreset(raw.preset);

  let consola: NextLoggerConfig["consola"];
  if (raw.consola === undefined) {
    consola = preset.consola as Partial<ConsolaOptions> | undefined;
  } else if (isPlainObject(raw.consola)) {
    consola = { ...preset.consola, ...raw.consola };
  } else {
    consola = raw.consola; // a live instance or factory wins outright
  }

  return {
    ...preset,
    ...raw,
    consola,
    reporters: raw.reporters ?? preset.reporters,
  };
}
