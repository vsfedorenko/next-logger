/**
 * Turning console-style arguments into structured data.
 *
 * A console call mixes strings, numbers, objects and errors in one argument
 * list, optionally with printf-style placeholders (`"%s took %dms"`). Every
 * structured sink — the JSON reporter, Datadog, OTLP, Sentry, the pino bridge,
 * the dev log viewer — needs the same split: a human-readable message, plus
 * the structured payloads. This module is that one rule.
 */

import type { LogObject } from "consola/core";

/** A serialised `Error` (with its `cause` chain and own enumerable fields). */
export interface SerializedError {
  name: string;
  message: string;
  stack?: string;
  cause?: unknown;
  [key: string]: unknown;
}

const MAX_CAUSE_DEPTH = 8;

/**
 * Serialises an `Error` into plain data: `name`, `message`, `stack`, the
 * `cause` chain (bounded) and any own enumerable properties such as `code`
 * or `status`. `AggregateError.errors` are serialised too.
 */
export function serializeError(error: Error, depth = 0): SerializedError {
  const out: SerializedError = { name: error.name, message: error.message };
  if (error.stack !== undefined) out.stack = error.stack;
  for (const [key, value] of Object.entries(error)) {
    if (key in out || key === "cause") continue;
    out[key] = value;
  }
  if (error.cause !== undefined && depth < MAX_CAUSE_DEPTH) {
    out.cause =
      error.cause instanceof Error ? serializeError(error.cause, depth + 1) : error.cause;
  }
  if (error instanceof AggregateError && Array.isArray(error.errors)) {
    out.errors = error.errors.map((e: unknown) =>
      e instanceof Error && depth < MAX_CAUSE_DEPTH ? serializeError(e, depth + 1) : e,
    );
  }
  return out;
}

/**
 * Converts any value into something `JSON.stringify` accepts without
 * throwing or losing information silently: errors are serialised, `bigint`
 * becomes a string, dates become ISO strings, `Map`/`Set` become an object /
 * array, functions and symbols become descriptive strings, and cycles become
 * `"[Circular]"`.
 */
export function toJsonSafe(value: unknown): unknown {
  return safe(value, new WeakSet());
}

function safe(value: unknown, seen: WeakSet<object>): unknown {
  switch (typeof value) {
    case "string":
    case "boolean":
    case "undefined":
      return value;
    case "number":
      return Number.isFinite(value) ? value : String(value);
    case "bigint":
      return value.toString();
    case "symbol":
      return value.toString();
    case "function":
      return `[Function: ${value.name || "anonymous"}]`;
  }
  if (value === null) return null;
  const obj = value as object;
  if (seen.has(obj)) return "[Circular]";
  seen.add(obj);
  try {
    if (obj instanceof Date) {
      return Number.isNaN(obj.getTime()) ? "Invalid Date" : obj.toISOString();
    }
    if (obj instanceof Error) return safe(serializeError(obj), seen);
    if (obj instanceof RegExp) return obj.toString();
    if (Array.isArray(obj)) return obj.map((v) => safe(v, seen));
    if (obj instanceof Map) {
      const out: Record<string, unknown> = {};
      for (const [k, v] of obj) out[String(k)] = safe(v, seen);
      return out;
    }
    if (obj instanceof Set) return [...obj].map((v) => safe(v, seen));
    if (ArrayBuffer.isView(obj)) return `[${obj.constructor.name} (${obj.byteLength} bytes)]`;
    if (typeof (obj as { toJSON?: unknown }).toJSON === "function") {
      try {
        return safe((obj as { toJSON(): unknown }).toJSON(), seen);
      } catch {
        return "[Unserializable]";
      }
    }
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) out[k] = safe(v, seen);
    return out;
  } finally {
    // A value may legitimately appear twice side by side (not a cycle).
    seen.delete(obj);
  }
}

/** True for `{}`-style objects (plain or null-prototype), not class instances. */
export function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null) return false;
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === null || proto === Object.prototype;
}

/** True for strings, numbers, booleans, bigints, symbols, null and undefined. */
function isPrimitive(value: unknown): boolean {
  return value === null || (typeof value !== "object" && typeof value !== "function");
}

const PLACEHOLDER = /%[sdifjoOc%]/g;

/**
 * Applies printf-style placeholders the way `console.log` does when the first
 * argument is a string containing them (`%s %d %i %f %j %o %O %c %%`).
 *
 * Returns the formatted first argument and the arguments left over. Without
 * placeholders it returns `args` unchanged.
 */
export function applyPlaceholders(args: readonly unknown[]): unknown[] {
  const [first, ...rest] = args;
  if (typeof first !== "string" || !first.includes("%")) return [...args];
  let index = 0;
  const formatted = first.replace(PLACEHOLDER, (token) => {
    if (token === "%%") return "%";
    if (index >= rest.length) return token;
    const value = rest[index++];
    switch (token) {
      case "%s":
        return typeof value === "string" ? value : stringify(value);
      case "%d":
      case "%i": {
        if (typeof value === "bigint") return `${value}n`;
        const n = Number(value);
        return String(token === "%i" ? Math.trunc(n) : n);
      }
      case "%f":
        return String(Number(value));
      case "%c":
        return "";
      default:
        return stringify(value);
    }
  });
  return [formatted, ...rest.slice(index)];
}

function stringify(value: unknown): string {
  if (isPrimitive(value)) return String(value);
  if (value instanceof Error) return value.stack ?? `${value.name}: ${value.message}`;
  try {
    return JSON.stringify(toJsonSafe(value)) ?? String(value);
  } catch {
    return String(value);
  }
}

/** Options for {@link splitLogArgs}: how an `Error` argument is keyed and shaped. */
export interface SplitLogArgsOptions {
  /** Key for an `Error` argument. Default: `arg_${i}`. */
  errorKey?(index: number): string;
  /** Serialiser for an `Error` argument. Default: {@link serializeError}. */
  serializeError?(error: Error): Record<string, unknown>;
}

/** Result of {@link splitLogArgs}. */
export interface SplitLogArgs {
  /** Message pieces: `logObj.message`, then primitive args, in call order. */
  messageParts: string[];
  /** Object and `Error` args keyed by argument position (`arg_0`, …). */
  structured: Record<string, unknown>;
}

/**
 * Splits a consola log object's arguments into message parts and structured
 * payloads keyed by position (the shape the Datadog, OTLP, Sentry and pino
 * reporters and the log viewer publish). Placeholders are applied first, so
 * `("%s took %dms", "build", 12)` yields the single part `"build took 12ms"`.
 */
export function splitLogArgs(
  logObj: Pick<LogObject, "args" | "message">,
  options: SplitLogArgsOptions = {},
): SplitLogArgs {
  const errorKey = options.errorKey ?? ((i: number) => `arg_${i}`);
  const toError = options.serializeError ?? ((e: Error) => serializeError(e));
  const messageParts: string[] = [];
  const structured: Record<string, unknown> = {};
  if (logObj.message) messageParts.push(String(logObj.message));
  const args = applyPlaceholders(logObj.args ?? []);
  args.forEach((arg, i) => {
    if (arg instanceof Error) structured[errorKey(i)] = toError(arg);
    else if (typeof arg === "object" && arg !== null) structured[`arg_${i}`] = arg;
    else messageParts.push(String(arg));
  });
  return { messageParts, structured };
}

/** A log call reduced to a message plus structured parts — see {@link toRecord}. */
export interface LogRecordParts {
  /** Primitive args and error messages, joined with a space, in call order. */
  message: string;
  /** Non-primitive args (objects, arrays, errors), in call order. */
  data: unknown[];
  /** The `Error` args, in call order. */
  errors: Error[];
}

/**
 * Reduces console-style arguments to a message and structured data:
 *
 * - placeholders are applied (`"%s took %dms"`);
 * - every primitive joins the message, wherever it appears in the call, so
 *   `("saved", obj, "in 3ms")` keeps both strings;
 * - an `Error` contributes its `message` to the text and is kept in `data`;
 * - objects and arrays go to `data` only.
 */
export function toRecord(args: readonly unknown[]): LogRecordParts {
  const parts: string[] = [];
  const data: unknown[] = [];
  const errors: Error[] = [];
  for (const arg of applyPlaceholders(args)) {
    if (arg instanceof Error) {
      if (arg.message) parts.push(arg.message);
      data.push(arg);
      errors.push(arg);
    } else if (isPrimitive(arg)) {
      if (arg !== "") parts.push(String(arg));
    } else {
      data.push(arg);
    }
  }
  return { message: parts.join(" "), data, errors };
}
