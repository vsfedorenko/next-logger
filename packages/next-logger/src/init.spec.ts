import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ConsolaInstance, LogObject } from "consola";

/**
 * init() / getLogger() / shutdown(): the runtime.
 *
 * State is process-wide (globalThis), so every test ends with shutdown() and
 * reloads the module to prove the state does not live in module scope.
 */

const ENV_KEYS = [
  "LOG_LEVEL",
  "NEXT_PUBLIC_LOG_LEVEL",
  "LOG_FORMAT",
  "NEXT_PUBLIC_LOG_FORMAT",
  "NEXT_LOGGER_CONFIG",
  "LOG_METADATA",
] as const;

describe("init", () => {
  const saved = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
  const originalLog = console.log;
  const originalStdoutWrite = process.stdout.write;

  beforeEach(() => {
    vi.resetModules();
    for (const k of ENV_KEYS) delete process.env[k];
  });

  afterEach(async () => {
    const { shutdown } = await import("./init.js");
    await shutdown();
    for (const k of ENV_KEYS) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  });

  /** Sends the logger's entries to an array instead of the terminal. */
  function record(logger: unknown): LogObject[] {
    const entries: LogObject[] = [];
    (logger as ConsolaInstance).setReporters([{ log: (o) => void entries.push(o) }]);
    return entries;
  }

  it("builds a consola instance from the defaults", async () => {
    const { init } = await import("./init.js");
    const logger = init();
    expect(typeof (logger as ConsolaInstance).addReporter).toBe("function");
    expect(logger.level).toBe(3);
  });

  it("patches console and the output streams by default", async () => {
    const { init } = await import("./init.js");
    init();
    expect(console.log).not.toBe(originalLog);
    expect(process.stdout.write).not.toBe(originalStdoutWrite);
  });

  it("console:false and streams:false leave them alone", async () => {
    const { init } = await import("./init.js");
    init({ console: false, streams: false });
    expect(console.log).toBe(originalLog);
    expect(process.stdout.write).toBe(originalStdoutWrite);
  });

  it("routes console.* through the logger with the console tag", async () => {
    const { init } = await import("./init.js");
    const entries = record(init({ streams: false }));
    console.warn("careful", { id: 1 });
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ type: "warn", tag: "console", args: ["careful", { id: 1 }] });
  });

  it("getLogger() returns the logger and throws before init()", async () => {
    const { init, getLogger } = await import("./init.js");
    expect(() => getLogger()).toThrow("@vsfedorenko/next-logger: call init() before getLogger().");
    const logger = init();
    expect(getLogger()).toBe(logger);
  });

  it("is idempotent across module reloads (HMR, Turbopack bundles)", async () => {
    const first = (await import("./init.js")).init();
    vi.resetModules();
    const second = (await import("./init.js")).init();
    expect(second).toBe(first);
  });

  it("a second copy of the module does not stack a second console patch", async () => {
    const { init } = await import("./init.js");
    const entries = record(init({ streams: false }));
    vi.resetModules();
    (await import("./init.js")).init({ streams: false });
    console.log("once");
    expect(entries).toHaveLength(1);
  });

  it("attaches LOG_METADATA to routed entries", async () => {
    process.env.LOG_METADATA = '{"service":"web","version":"1.2.3"}';
    const { init } = await import("./init.js");
    const entries = record(init({ streams: false }));
    console.info("boot");
    console.info("user", { id: 7 });
    expect(entries[0]?.args).toEqual(["boot", { service: "web", version: "1.2.3" }]);
    expect(entries[1]?.args).toEqual(["user", { service: "web", version: "1.2.3", id: 7 }]);
  });

  it("attaches the active request context to routed entries", async () => {
    const { init } = await import("./init.js");
    const { runWithLogContext } = await import("./features/request-scoped.js");
    const { correlationMiddleware } = await import("./features/correlation.js");
    const entries = record(init({ streams: false }));
    runWithLogContext({ route: "/api/x" }, () => console.info("inside"));
    console.info("outside");
    const request = { headers: new Headers({ "X-Request-ID": "req-42" }) };
    await correlationMiddleware()(request, async () => {
      await Promise.resolve();
      console.info("after await");
    });
    expect(entries[0]?.args).toEqual(["inside", { route: "/api/x" }]);
    expect(entries[1]?.args).toEqual(["outside"]);
    expect(entries[2]?.args).toEqual(["after await", { requestId: "req-42" }]);
  });

  it("getLogger() itself stays the plain backend instance", async () => {
    process.env.LOG_METADATA = '{"service":"web"}';
    const { init, getLogger } = await import("./init.js");
    const entries = record(init({ streams: false }));
    getLogger().info("direct");
    expect(entries[0]?.args).toEqual(["direct"]);
  });

  it("shutdown() restores console and streams and allows a fresh init()", async () => {
    const { init, shutdown } = await import("./init.js");
    const first = init();
    await shutdown();
    expect(console.log).toBe(originalLog);
    expect(process.stdout.write).toBe(originalStdoutWrite);
    expect(init()).not.toBe(first);
  });

  it("reads the config injected by withLogger", async () => {
    const { withLogger } = await import("./config/withLogger.js");
    const config = withLogger({ consola: { level: 5 } })({}) as { env: Record<string, string> };
    process.env.NEXT_LOGGER_CONFIG = config.env.NEXT_LOGGER_CONFIG;
    const { init } = await import("./init.js");
    expect(init({ console: false, streams: false }).level).toBe(5);
  });
});

describe("init / getLogger in the Edge Runtime", () => {
  const g = globalThis as { EdgeRuntime?: unknown };
  const originalWarn = console.warn;

  beforeEach(() => {
    vi.resetModules();
    g.EdgeRuntime = "edge-runtime";
  });

  afterEach(async () => {
    delete g.EdgeRuntime;
    const { shutdown } = await import("./init.js");
    await shutdown();
    vi.restoreAllMocks();
  });

  it("getLogger() returns a console logger instead of throwing", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { getLogger } = await import("./init.js");
    const logger = getLogger();
    expect(getLogger()).toBe(logger);
    logger.withTag("mw").warn("careful");
    expect(warn).toHaveBeenCalledWith("[mw]", "careful");
  });

  it("init() patches nothing and returns the same console logger", async () => {
    const { init, getLogger } = await import("./init.js");
    const logger = init();
    expect(logger).toBe(getLogger());
    expect(console.warn).toBe(originalWarn);
  });
});
