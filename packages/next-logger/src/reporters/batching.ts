/**
 * The shared engine of the HTTP reporters (Datadog, OTLP): buffer entries,
 * POST them in batches, and never lose a batch silently.
 *
 * - A batch is sent when it reaches `batchSize`, or `flushIntervalMs` after
 *   its first entry. The timer is `unref`'d: it never keeps the process alive.
 * - `flush()` sends what is buffered and resolves once every request in
 *   flight has settled.
 * - Every batching reporter is flushed on `beforeExit` and by
 *   {@link flushReporters} (which `shutdown()` calls), so short-lived
 *   processes don't drop their last batch.
 * - A network error or a non-2xx response is reported on stderr (rate-limited,
 *   never through the patched console, so it can't loop).
 */

import type { LogObject } from "consola/core";
import type { Reporter } from "../core/reporter.js";
import { globalSingleton } from "../core/global.js";
import { isEdgeRuntime } from "../core/runtime.js";
import { internalWarn } from "../core/internal.js";

/** Batching options shared by the HTTP reporters. */
export interface BatchingOptions {
  /** Entries per request (default 50). */
  batchSize?: number;
  /** Longest time an entry waits before being sent, in ms (default 5000). */
  flushIntervalMs?: number;
}

/** A reporter with a {@link FlushableReporter.flush} to send what is buffered. */
export interface FlushableReporter extends Reporter {
  /** Sends the buffered entries; resolves when every request in flight has settled. */
  flush(): Promise<void>;
}

export const DEFAULT_BATCH_SIZE = 50;
export const DEFAULT_FLUSH_INTERVAL_MS = 5_000;

/** Configuration of {@link createBatchingReporter}. */
export interface BatchingConfig<TEntry> extends BatchingOptions {
  /** Endpoint the batches are POSTed to. */
  url: string;
  /** Request headers (content type, API key, …). */
  headers: Record<string, string>;
  /** Converts a log object to a wire entry. */
  toEntry(logObj: LogObject): TEntry;
  /** Builds the request body from a batch. */
  buildBody(batch: TEntry[]): string;
  /** Reporter name used in diagnostics (`"datadog"`). */
  label: string;
  /** Plural noun used in diagnostics (`"entries"`). */
  entryNoun: string;
  /** The `fetch` implementation (tests inject one). */
  transport?: typeof fetch;
}

const live = globalSingleton("batching-reporters", () => {
  const set = new Set<FlushableReporter>();
  // No `beforeExit` in the Edge Runtime (and touching `process.once` there
  // throws at import time); edge code flushes with flushReporters().
  if (!isEdgeRuntime() && typeof process !== "undefined" && typeof process.once === "function") {
    process.once("beforeExit", () => {
      void flushAll(set);
    });
  }
  return set;
});

function flushAll(set: Set<FlushableReporter>): Promise<void> {
  return Promise.all([...set].map((r) => r.flush())).then(() => undefined);
}

/** Flushes every batching reporter in the process. */
export function flushReporters(): Promise<void> {
  return flushAll(live);
}

/** Creates a batching HTTP reporter — see the module docs. */
export function createBatchingReporter<TEntry>(config: BatchingConfig<TEntry>): FlushableReporter {
  const batchSize = Math.max(1, config.batchSize ?? DEFAULT_BATCH_SIZE);
  const interval = config.flushIntervalMs ?? DEFAULT_FLUSH_INTERVAL_MS;
  const transport = config.transport ?? fetch;
  let buffer: TEntry[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  const inFlight = new Set<Promise<void>>();

  const send = (batch: TEntry[]): void => {
    const drop = (reason: string): void =>
      internalWarn(`${config.label} reporter dropped a batch of ${batch.length} ${config.entryNoun} (${reason})`);
    let request: Promise<void>;
    try {
      request = transport(config.url, {
        method: "POST",
        headers: config.headers,
        body: config.buildBody(batch),
      }).then(
        (res) => {
          if (res && res.ok === false) drop(`HTTP ${res.status}`);
        },
        (err: unknown) => drop(String(err)),
      );
    } catch (err) {
      drop(String(err));
      return;
    }
    inFlight.add(request);
    void request.finally(() => inFlight.delete(request));
  };

  const flushBuffer = (): void => {
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
    if (buffer.length === 0) return;
    const batch = buffer;
    buffer = [];
    send(batch);
  };

  const reporter: FlushableReporter = {
    log(logObj) {
      let entry: TEntry;
      try {
        entry = config.toEntry(logObj);
      } catch (err) {
        internalWarn(`${config.label} reporter could not convert a log entry (${String(err)})`);
        return;
      }
      buffer.push(entry);
      if (buffer.length >= batchSize) {
        flushBuffer();
      } else if (timer === undefined) {
        timer = setTimeout(flushBuffer, interval);
        timer.unref?.();
      }
    },
    async flush() {
      flushBuffer();
      await Promise.allSettled([...inFlight]);
    },
  };
  live.add(reporter);
  return reporter;
}
