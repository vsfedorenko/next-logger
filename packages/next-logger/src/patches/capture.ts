/**
 * The stream capture: routes everything written to `process.stdout` /
 * `process.stderr` through the logger — output that bypasses `console`
 * (direct `process.stdout.write`, Next.js internals, plugins) included.
 *
 * - **One write, one entry.** A `write()` call is one logical message, so a
 *   multi-line write (a stack trace, a pretty-printed object) becomes ONE log
 *   entry, classified by its first line. Text without a trailing newline is
 *   held until the newline arrives (or ~50 ms pass).
 * - **Replace, never mirror.** A captured write reaches the terminal only as
 *   the logger's formatted output.
 * - **No loops.** Writes made while the logger runs (its own reporters) pass
 *   straight through — see `core/guard`. As a second line of defence, lines
 *   that already look like the pipeline's output (a JSON log line, a consola
 *   line) pass through too.
 * - **Redraws pass through.** Writes without a newline that carry a carriage
 *   return or only control sequences (spinners, progress bars) go out as-is.
 * - **Honours the stream contract.** The write callback still fires and
 *   `write()` returns `true`.
 * - **Single instance.** Capturing again (HMR) replaces the previous hook.
 */

import { globalSingleton } from "../core/global.js";
import { inPipeline, runInPipeline } from "../core/guard.js";
import type { Logger } from "../core/logger.js";
import {
  ERROR_MARKERS,
  HTTP_REQUEST_LOG_CAPTURE,
  INFO_MARKERS,
  NEXT_TAG,
  WARN_MARKERS,
  stripAnsi,
  stripInfoPrefix,
} from "./next.js";

type StreamName = "stdout" | "stderr";
type CaptureLevel = "info" | "warn" | "error" | "debug";

/** A captured message: the level and tag to log it with. */
export interface CapturedLine {
  level: CaptureLevel;
  tag: string;
  message: string;
}

/**
 * Matches lines this library (or a structured logger behind it) already
 * formatted: consola's basic (`[tag] [info] …`, `[info] [tag] …`) and fancy
 * (`ℹ …`, `7:12:32 PM [tag] …`) shapes and JSON log lines.
 */
export const OWN_OUTPUT =
  /^\d{1,2}:\d{2}:\d{2}\s+(AM|PM)\s*\[|^\s*(ERROR|WARN|INFO|LOG|DEBUG|TRACE|[ℹ⨯✖✔✓✗])\s*\[|^\[[^\]]*\]\s*(ERROR|WARN|INFO|LOG|DEBUG|TRACE|[ℹ⨯✖✔✓✗⚠◐⚙❯›√×‼]|i(?=\s))|^\[(fatal|error|warn|log|info|success|fail|ready|start|box|debug|trace|verbose)\]\s|^\s*\{["}].*\}\s*$|^\s*\{\s*"(level|time|pid|msg|name)"/;

/**
 * Classifies one line (the first line of a captured write). Unrecognised
 * lines still get a shape: `info`/`stdout`, or `error`/`stderr`.
 */
export function parseLine(line: string, stream: StreamName): CapturedLine {
  const base: CapturedLine = {
    level: stream === "stderr" ? "error" : "info",
    tag: stream,
    message: line,
  };
  const head = stripInfoPrefix(stripAnsi(line).trim());
  if (head === "") return { ...base, level: "info" };
  if (INFO_MARKERS.some((m) => head.startsWith(m))) return { ...base, level: "info", tag: NEXT_TAG };
  if (WARN_MARKERS.some((m) => head.startsWith(m))) return { ...base, level: "warn", tag: NEXT_TAG };
  if (ERROR_MARKERS.some((m) => head.startsWith(m))) return { ...base, level: "error", tag: NEXT_TAG };
  const request = HTTP_REQUEST_LOG_CAPTURE.exec(head);
  if (request) {
    const status = Number(request[3]);
    const level = status >= 500 ? "error" : status >= 400 ? "warn" : "info";
    return { ...base, level, tag: NEXT_TAG };
  }
  if (/^(\[[^\]]*\]\s*)*(ERROR\b|Error:|\w*Error:)/.test(head)) return { ...base, level: "error" };
  if (/^(\[[^\]]*\]\s*)*(WARN|Warning:)/.test(head)) return { ...base, level: "warn" };
  return base;
}

const PARTIAL_FLUSH_MS = 50;

type WriteCallback = (err?: Error | null) => void;
type Write = NodeJS.WriteStream["write"];

function hook(stream: NodeJS.WriteStream, name: StreamName, logger: Logger): () => void {
  const real = stream.write;
  const passThrough = (...args: unknown[]): boolean =>
    (real as (...a: unknown[]) => boolean).apply(stream, args);
  const children = new Map<string, Logger>();
  const tagged = (tag: string): Logger => {
    let child = children.get(tag);
    if (!child) children.set(tag, (child = logger.withTag(tag)));
    return child;
  };

  let pending = "";
  let timer: ReturnType<typeof setTimeout> | undefined;

  const emit = (text: string): void => {
    const body = text.replace(/\r?\n$/, "");
    const clean = stripAnsi(body);
    if (clean.trim() === "") return; // blank lines are noise
    const first = clean.split("\n", 1)[0] ?? "";
    if (OWN_OUTPUT.test(first.trim())) {
      runInPipeline(() => passThrough(text.endsWith("\n") ? text : `${text}\n`));
      return;
    }
    const parsed = parseLine(first, name);
    try {
      runInPipeline(() => tagged(parsed.tag)[parsed.level](clean));
    } catch {
      runInPipeline(() => passThrough(text.endsWith("\n") ? text : `${text}\n`));
    }
  };

  const flushPending = (): void => {
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
    if (pending === "") return;
    const text = pending;
    pending = "";
    emit(text);
  };

  const hooked = function (this: unknown, chunk: unknown, ...rest: unknown[]): boolean {
    if (inPipeline()) return passThrough(chunk, ...rest);
    const text =
      typeof chunk === "string"
        ? chunk
        : chunk instanceof Uint8Array
          ? Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength).toString("utf8")
          : String(chunk);

    const newline = text.lastIndexOf("\n");
    if (newline === -1) {
      // A redraw (spinner, progress bar) or a fragment of a line.
      if (pending === "" && (text.includes("\r") || stripAnsi(text).trim() === "")) {
        return passThrough(chunk, ...rest);
      }
      pending += text;
      timer ??= setTimeout(flushPending, PARTIAL_FLUSH_MS);
      timer.unref?.();
    } else {
      const complete = pending + text.slice(0, newline + 1);
      pending = text.slice(newline + 1);
      if (timer !== undefined && pending === "") {
        clearTimeout(timer);
        timer = undefined;
      }
      emit(complete);
      if (pending !== "") {
        timer ??= setTimeout(flushPending, PARTIAL_FLUSH_MS);
        timer.unref?.();
      }
    }
    const callback = rest.find((arg): arg is WriteCallback => typeof arg === "function");
    if (callback) process.nextTick(callback);
    return true;
  } as Write;

  stream.write = hooked;
  return () => {
    flushPending();
    if (stream.write === hooked) stream.write = real;
  };
}

const state = globalSingleton<{ dispose?: () => void }>("stream-capture", () => ({}));

/** Removes the stream capture, if installed (flushing any held partial line). */
export function releaseStreams(): void {
  const dispose = state.dispose;
  state.dispose = undefined;
  dispose?.();
}

/**
 * Captures `process.stdout` / `process.stderr` into `logger`. Replaces any
 * previous capture. Returns a function that removes it.
 */
export function captureStreams(logger: Logger): () => void {
  releaseStreams();
  const disposers = (["stdout", "stderr"] as const).map((name) => hook(process[name], name, logger));
  const dispose = (): void => {
    for (const d of disposers) d();
    if (state.dispose === dispose) state.dispose = undefined;
  };
  state.dispose = dispose;
  return dispose;
}
