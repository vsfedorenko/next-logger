/**
 * Pretty-printing for JSON log lines — the engine behind `next-logger pretty`.
 *
 * Reads the NDJSON that `LOG_FORMAT=json` (or the pino / winston backends)
 * write and turns each line into one readable, optionally coloured line:
 *
 * ```text
 * 10:00:00.000 INFO  [console] user signed in requestId=abc {"id":42}
 * ```
 *
 * Lines that aren't JSON objects (Next.js banners, stack traces printed by
 * other tools) pass through unchanged, so the whole output of `next start`
 * can be piped through it.
 */

import { LogLevels, type LogLevel } from "consola/core";
import { clampLevel } from "../core/levels.js";

/** Options for {@link prettyLine} and {@link prettyStream}. */
export interface PrettyOptions {
  /** Use ANSI colours. Default: `false`. */
  color?: boolean;
  /**
   * Show entries at this consola level or more severe (`1` = warnings and
   * errors). Lines that aren't JSON are always shown. Default: everything.
   */
  level?: LogLevel;
  /** Show only entries with this tag (exact match). */
  tag?: string;
  /** Print the time of each entry. Default: `true`. */
  time?: boolean;
}

/** One log entry as read from a JSON line, whatever wrote it. */
export interface ParsedEntry {
  /** consola numeric level (`0` error … `5` trace). */
  level: number;
  /** Label to show: the log type (`success`, `ready`, …) or level name. */
  label: string;
  tag: string;
  msg: string;
  /** The entry's time, if the line carries one. */
  time?: Date;
  /** Object and error arguments (`args`). */
  args: unknown[];
  /** Every other field (`requestId`, `userId`, …). */
  fields: Record<string, unknown>;
}

// pino's numeric levels.
const PINO_LEVELS: Record<number, [number, string]> = {
  10: [5, "trace"],
  20: [4, "debug"],
  30: [3, "info"],
  40: [1, "warn"],
  50: [0, "error"],
  60: [0, "fatal"],
};

// Names that consola doesn't know (winston's npm levels) or ranks at ±Infinity.
const EXTRA_LEVELS: Record<string, number> = {
  http: 3,
  verbose: 5,
  silly: 5,
  critical: 0,
  alert: 0,
  emerg: 0,
  notice: 3,
  warning: 1,
};

// Fields that are part of the line's shape, not user data.
const SHAPE_FIELDS = new Set(["level", "type", "tag", "msg", "message", "date", "time", "timestamp", "args", "pid", "hostname", "v"]);

function levelOf(raw: unknown): [number, string] | undefined {
  if (typeof raw === "number") {
    if (raw in PINO_LEVELS) return PINO_LEVELS[raw];
    return [clampLevel(raw), String(raw)];
  }
  if (typeof raw !== "string") return undefined;
  const name = raw.toLowerCase();
  if (name in EXTRA_LEVELS) return [EXTRA_LEVELS[name] as number, name];
  const known = (LogLevels as Record<string, number>)[name];
  if (known === undefined) return undefined;
  return [clampLevel(known), name];
}

function timeOf(raw: unknown): Date | undefined {
  if (typeof raw !== "string" && typeof raw !== "number") return undefined;
  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

/**
 * Parses one line. Returns `undefined` when the line isn't a JSON object
 * with a recognisable level (next-logger, pino and winston lines all are).
 */
export function parseEntry(line: string): ParsedEntry | undefined {
  const text = line.trim();
  if (!text.startsWith("{")) return undefined;
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (value === null || typeof value !== "object" || Array.isArray(value)) return undefined;
  const obj = value as Record<string, unknown>;
  const level = levelOf(obj.level);
  if (!level) return undefined;

  const fields: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(obj)) {
    if (!SHAPE_FIELDS.has(key)) fields[key] = field;
  }
  const msg = typeof obj.msg === "string" ? obj.msg : typeof obj.message === "string" ? obj.message : "";
  const type = typeof obj.type === "string" && obj.type !== "" ? obj.type : level[1];
  return {
    level: level[0],
    label: type,
    tag: typeof obj.tag === "string" ? obj.tag : "",
    msg,
    time: timeOf(obj.date ?? obj.time ?? obj.timestamp),
    args: Array.isArray(obj.args) ? obj.args : [],
    fields,
  };
}

const ANSI = {
  reset: "\u001b[0m",
  bold: "\u001b[1m",
  dim: "\u001b[2m",
  red: "\u001b[31m",
  green: "\u001b[32m",
  yellow: "\u001b[33m",
  blue: "\u001b[34m",
  magenta: "\u001b[35m",
  cyan: "\u001b[36m",
  gray: "\u001b[90m",
};

function labelColor(entry: ParsedEntry): string {
  if (entry.label === "success" || entry.label === "ready") return ANSI.green;
  if (entry.label === "start") return ANSI.magenta;
  switch (entry.level) {
    case 0:
      return ANSI.red;
    case 1:
      return ANSI.yellow;
    case 2:
      return "";
    case 3:
      return ANSI.cyan;
    default:
      return ANSI.gray;
  }
}

function pad(value: number, width: number): string {
  return String(value).padStart(width, "0");
}

function formatTime(date: Date): string {
  return `${pad(date.getHours(), 2)}:${pad(date.getMinutes(), 2)}:${pad(date.getSeconds(), 2)}.${pad(date.getMilliseconds(), 3)}`;
}

function isErrorLike(value: unknown): value is { stack: string } {
  return value !== null && typeof value === "object" && typeof (value as { stack?: unknown }).stack === "string";
}

function inline(value: unknown): string {
  if (typeof value === "string") return /^[^\s"=]+$/.test(value) ? value : JSON.stringify(value);
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}

/** Formats one parsed entry as a single (possibly multi-line) string. */
export function formatEntry(entry: ParsedEntry, options: PrettyOptions = {}): string {
  const paint = (code: string, text: string) => (options.color && code ? `${code}${text}${ANSI.reset}` : text);
  const parts: string[] = [];
  if (options.time !== false && entry.time) parts.push(paint(ANSI.gray, formatTime(entry.time)));
  parts.push(paint(`${ANSI.bold}${labelColor(entry)}`, entry.label.toUpperCase().padEnd(5)));
  if (entry.tag) parts.push(paint(ANSI.blue, `[${entry.tag}]`));
  if (entry.msg) parts.push(entry.msg);

  const stacks: string[] = [];
  for (const [key, value] of Object.entries(entry.fields)) {
    if (isErrorLike(value)) stacks.push(value.stack);
    else parts.push(paint(ANSI.dim, `${key}=${inline(value)}`));
  }
  for (const arg of entry.args) {
    if (isErrorLike(arg)) stacks.push(arg.stack);
    else parts.push(paint(ANSI.dim, inline(arg)));
  }

  let out = parts.join(" ");
  for (const stack of stacks) {
    const indented = stack
      .split("\n")
      .map((line) => `    ${line}`)
      .join("\n");
    out += `\n${paint(ANSI.gray, indented)}`;
  }
  return out;
}

/**
 * Pretty-prints one line. Returns `undefined` when `level` or `tag` filters
 * the entry out; a line that isn't a log entry comes back unchanged.
 */
export function prettyLine(line: string, options: PrettyOptions = {}): string | undefined {
  const entry = parseEntry(line);
  if (!entry) return line;
  if (options.level !== undefined && entry.level > options.level) return undefined;
  if (options.tag !== undefined && entry.tag !== options.tag) return undefined;
  return formatEntry(entry, options);
}

/** Where pretty lines go. */
export interface PrettyOutput {
  write(chunk: string): unknown;
}

/**
 * Reads `input` line by line and writes the pretty form of each line to
 * `output`. Resolves when the input ends.
 */
export async function prettyStream(input: AsyncIterable<string | Uint8Array>, output: PrettyOutput, options: PrettyOptions = {}): Promise<void> {
  const decoder = new TextDecoder();
  let buffered = "";
  const flush = (line: string) => {
    const pretty = prettyLine(line.endsWith("\r") ? line.slice(0, -1) : line, options);
    if (pretty !== undefined) output.write(`${pretty}\n`);
  };
  for await (const chunk of input) {
    buffered += typeof chunk === "string" ? chunk : decoder.decode(chunk, { stream: true });
    let newline = buffered.indexOf("\n");
    while (newline !== -1) {
      flush(buffered.slice(0, newline));
      buffered = buffered.slice(newline + 1);
      newline = buffered.indexOf("\n");
    }
  }
  buffered += decoder.decode();
  if (buffered !== "") flush(buffered);
}
