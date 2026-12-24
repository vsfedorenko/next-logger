import { describe, expect, it, vi } from "vitest";
import type { LogObject } from "consola/core";
import { createBatchingReporter, flushReporters } from "./batching.js";
import { resetInternalWarnings } from "../core/internal.js";

const entry = (message: string): LogObject => ({ message, args: [], level: 3 }) as unknown as LogObject;

function reporter(transport: typeof fetch, batchSize = 100) {
  return createBatchingReporter<string>({
    url: "http://sink.test",
    headers: {},
    toEntry: (o) => String(o.message),
    buildBody: (batch) => JSON.stringify(batch),
    label: "test",
    entryNoun: "entries",
    batchSize,
    flushIntervalMs: 60_000,
    transport,
  });
}

describe("reporters/batching", () => {
  it("flushReporters() sends every live reporter's buffer", async () => {
    const sent: string[] = [];
    const transport = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      sent.push(String(init?.body));
      return new Response("{}");
    }) as unknown as typeof fetch;
    const a = reporter(transport);
    const b = reporter(transport);
    a.log(entry("a"), { options: {} } as never);
    b.log(entry("b"), { options: {} } as never);
    await flushReporters();
    expect(sent.sort()).toEqual(['["a"]', '["b"]']);
  });

  it("the interval timer does not keep the process alive", () => {
    vi.useFakeTimers();
    const unref = vi.fn();
    const realSetTimeout = globalThis.setTimeout;
    vi.spyOn(globalThis, "setTimeout").mockImplementation(((fn: () => void, ms?: number) => {
      const t = realSetTimeout(fn, ms);
      return Object.assign(t, { unref });
    }) as unknown as typeof setTimeout);
    reporter(vi.fn() as unknown as typeof fetch).log(entry("x"), { options: {} } as never);
    expect(unref).toHaveBeenCalled();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("a transport that throws synchronously is reported, not thrown", async () => {
    resetInternalWarnings();
    const stderr = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    const r = reporter((() => {
      throw new Error("bad url");
    }) as unknown as typeof fetch, 1);
    expect(() => r.log(entry("x"), { options: {} } as never)).not.toThrow();
    expect(String(stderr.mock.calls[0]?.[0])).toContain("dropped a batch of 1 entries (Error: bad url)");
    stderr.mockRestore();
  });

  it("an entry that can't be converted is reported and skipped", () => {
    resetInternalWarnings();
    const stderr = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    const r = createBatchingReporter<string>({
      url: "http://sink.test",
      headers: {},
      toEntry: () => {
        throw new Error("nope");
      },
      buildBody: JSON.stringify,
      label: "test",
      entryNoun: "entries",
      transport: vi.fn() as unknown as typeof fetch,
    });
    expect(() => r.log(entry("x"), { options: {} } as never)).not.toThrow();
    expect(String(stderr.mock.calls[0]?.[0])).toContain("could not convert a log entry");
    stderr.mockRestore();
  });
});

describe("reporters/batching in the Edge Runtime", () => {
  it("doesn't touch process.once at import time", async () => {
    const key = Symbol.for("@vsfedorenko/next-logger/batching-reporters");
    const g = globalThis as Record<symbol, unknown> & { EdgeRuntime?: unknown };
    const saved = g[key];
    delete g[key];
    g.EdgeRuntime = "edge-runtime";
    const once = vi.spyOn(process, "once");
    try {
      vi.resetModules();
      const mod = await import("./batching.js");
      await mod.flushReporters();
      expect(once).not.toHaveBeenCalled();
    } finally {
      once.mockRestore();
      delete g.EdgeRuntime;
      g[key] = saved;
      vi.resetModules();
    }
  });
});
