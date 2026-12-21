/**
 * The dev log viewer's ring buffer. It lives on `globalThis`, so the reporter
 * (attached from instrumentation) and the route handler (a separate bundle)
 * see the same entries.
 */

import { globalSingleton } from "../core/global.js";

/** One captured entry. */
export interface LogViewerEntry {
  /** Epoch milliseconds. */
  time: number;
  /** Consola level, clamped to 0–5. */
  level: number;
  /** `ERROR`, `WARN`, `LOG`, `INFO`, `DEBUG` or `TRACE`. */
  levelName: string;
  tag: string;
  message: string;
  /** Object and error arguments keyed by position (`arg_0`, …). */
  extras: Record<string, unknown>;
}

/** Options for the viewer reporter. */
export interface LogViewerOptions {
  /** Entries kept (oldest dropped first). Default 500; fixed by the first reporter. */
  capacity?: number;
}

const DEFAULT_CAPACITY = 500;

interface ViewerStore {
  buffer: LogViewerEntry[];
  capacity: number;
}

const holder = globalSingleton<{ store?: ViewerStore }>("log-viewer", () => ({}));

/** The shared store, created on first use with `options.capacity`. */
export function getStore(options?: LogViewerOptions): ViewerStore {
  holder.store ??= {
    buffer: [],
    capacity: Math.max(1, Math.floor(options?.capacity ?? DEFAULT_CAPACITY)),
  };
  return holder.store;
}

/** Appends an entry, dropping the oldest beyond capacity. */
export function pushEntry(entry: LogViewerEntry, options?: LogViewerOptions): void {
  const store = getStore(options);
  store.buffer.push(entry);
  if (store.buffer.length > store.capacity) store.buffer.splice(0, store.buffer.length - store.capacity);
}

/** Drops the store (entries and capacity). Mainly for tests. */
export function resetLogViewer(): void {
  holder.store = undefined;
}

/** A copy of the captured entries, oldest first. */
export function getLogViewerEntries(): readonly LogViewerEntry[] {
  return getStore().buffer.map((entry) => ({ ...entry, extras: { ...entry.extras } }));
}
