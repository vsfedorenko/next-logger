/**
 * The redaction reporter: a decorator that scrubs secrets from a log entry
 * before handing it to the reporter it wraps.
 *
 * ```ts
 * import { createJsonReporter, createRedactionReporter } from "@vsfedorenko/next-logger";
 * logger.setReporters([createRedactionReporter({ reporter: createJsonReporter() })]);
 * ```
 *
 * Two mechanisms:
 *
 * - **Patterns** scrub matching text anywhere in a string: the message, string
 *   arguments, nested string values, and an `Error`'s message and stack.
 *   Defaults: e-mail addresses, card-like digit runs, JWTs and long hex
 *   tokens. A string pattern matches literally and case-insensitively.
 * - **Keys** replace the whole value of any object property whose name
 *   contains one of them, case-insensitively (`password`, `token`, `cookie`,
 *   `authorization`, …).
 *
 * The original arguments are never mutated.
 */

import type { ConsolaOptions, ConsolaReporter, LogObject } from "consola/core";
import type { Reporter } from "../core/reporter.js";

/** Options for {@link createRedactionReporter}. */
export interface RedactionOptions {
  /** The reporter that receives the scrubbed entry. */
  reporter: ConsolaReporter;
  /** Text patterns to scrub (default: {@link DEFAULT_PATTERNS}). */
  patterns?: (RegExp | string)[];
  /** Replacement text (default: `"[REDACTED]"`). */
  replacement?: string;
  /** Property names whose values are replaced (default: {@link DEFAULT_KEYS}). */
  keys?: string[];
}

/**
 * Default patterns: e-mails, card-like numbers, JWTs, long hex tokens.
 *
 * They run on every log line, so each is written to stay linear on hostile
 * input: the e-mail pattern only starts at the beginning of a run of
 * local-part characters and bounds each part to its RFC length (the 0.9
 * pattern took quadratic time on a long run of such characters).
 */
export const DEFAULT_PATTERNS: readonly RegExp[] = [
  /(?<![a-zA-Z0-9._%+-])[a-zA-Z0-9._%+-]{1,64}@[a-zA-Z0-9-]{1,63}(?:\.[a-zA-Z0-9-]{1,63})*\.[a-zA-Z]{2,63}\b/g,
  /\b(?:\d[ -]*?){13,19}\b/g,
  /\beyJ[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+\b/g,
  /\b[a-fA-F0-9]{32,}\b/g,
];

/** Default sensitive key fragments (matched as case-insensitive substrings). */
export const DEFAULT_KEYS: readonly string[] = [
  "password",
  "passwd",
  "secret",
  "token",
  "apikey",
  "api_key",
  "authorization",
  "auth",
  "cookie",
  "session",
  "privatekey",
  "private_key",
];

/** Default replacement text. */
export const DEFAULT_REPLACEMENT = "[REDACTED]";

interface Scrubber {
  text(input: string): string;
  value(input: unknown): unknown;
}

/** Compiles a pattern into a global regex (a non-global regex would replace once). */
function compile(pattern: RegExp | string): RegExp {
  if (typeof pattern === "string") {
    return new RegExp(pattern.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");
  }
  return pattern.global ? pattern : new RegExp(pattern.source, `${pattern.flags}g`);
}

function createScrubber(options: Omit<RedactionOptions, "reporter">): Scrubber {
  const replacement = options.replacement ?? DEFAULT_REPLACEMENT;
  const regexes = (options.patterns ?? DEFAULT_PATTERNS).map(compile);
  const keys = (options.keys ?? DEFAULT_KEYS).map((k) => k.toLowerCase());
  const sensitive = (key: string): boolean => {
    const lower = key.toLowerCase();
    return keys.some((k) => lower.includes(k));
  };

  const text = (input: string): string => {
    let out = input;
    for (const re of regexes) {
      re.lastIndex = 0;
      out = out.replace(re, replacement);
    }
    return out;
  };

  const value = (input: unknown, seen: WeakSet<object>): unknown => {
    if (typeof input === "string") return text(input);
    if (typeof input !== "object" || input === null) return input;
    if (seen.has(input)) return "[Circular]";
    seen.add(input);
    try {
      if (input instanceof Error) return scrubError(input, seen);
      if (Array.isArray(input)) return input.map((v) => value(v, seen));
      if (input instanceof Map) {
        return new Map(
          [...input].map(([k, v]) => [k, typeof k === "string" && sensitive(k) ? replacement : value(v, seen)]),
        );
      }
      if (input instanceof Set) return new Set([...input].map((v) => value(v, seen)));
      if (input instanceof Date || input instanceof RegExp) return input;
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(input)) {
        out[k] = sensitive(k) ? replacement : value(v, seen);
      }
      return out;
    } finally {
      seen.delete(input);
    }
  };

  const scrubError = (error: Error, seen: WeakSet<object>): Error => {
    const clone = Object.create(Object.getPrototypeOf(error) as object) as Error;
    Object.defineProperty(clone, "message", {
      value: text(error.message),
      writable: true,
      configurable: true,
    });
    Object.defineProperty(clone, "name", { value: error.name, writable: true, configurable: true });
    if (error.stack !== undefined) {
      Object.defineProperty(clone, "stack", {
        value: text(error.stack),
        writable: true,
        configurable: true,
      });
    }
    for (const [k, v] of Object.entries(error)) {
      (clone as unknown as Record<string, unknown>)[k] = sensitive(k) ? replacement : value(v, seen);
    }
    if (error.cause !== undefined) {
      Object.defineProperty(clone, "cause", {
        value: value(error.cause, seen),
        writable: true,
        configurable: true,
      });
    }
    return clone;
  };

  return { text, value: (input) => value(input, new WeakSet()) };
}

/** Wraps `options.reporter` so it only ever sees scrubbed entries. */
export function createRedactionReporter(options: RedactionOptions): Reporter {
  const scrub = createScrubber(options);
  const wrapped = options.reporter;
  return {
    log(logObj, ctx) {
      const clean: LogObject = {
        ...logObj,
        message: typeof logObj.message === "string" ? scrub.text(logObj.message) : logObj.message,
        args: (logObj.args ?? []).map((arg) => scrub.value(arg)),
      };
      wrapped.log(clean, ctx ?? { options: {} as ConsolaOptions });
    },
  };
}
