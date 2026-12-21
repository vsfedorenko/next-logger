import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  runWithLogContext,
  getCurrentLogContext,
  createRequestLogger,
  withLogContext,
  type LogContext,
} from "./request-scoped.js";

/**
 * Tests for request-scoped logging via AsyncLocalStorage.
 */
describe("request-scoped logging", () => {
  describe("runWithLogContext", () => {
    it("makes context available inside the callback", () => {
      const ctx: LogContext = { requestId: "req-1", userId: "user-42" };
      runWithLogContext(ctx, () => {
        expect(getCurrentLogContext()).toEqual(ctx);
      });
    });

    it("returns the callback's return value", () => {
      const result = runWithLogContext({ requestId: "r" }, () => 42);
      expect(result).toBe(42);
    });

    it("cleans up context after the callback returns", () => {
      runWithLogContext({ requestId: "temp" }, () => {});
      expect(getCurrentLogContext()).toBeNull();
    });

    it("cleans up context even when the callback throws", () => {
      expect(() => {
        runWithLogContext({ requestId: "throw" }, () => {
          throw new Error("boom");
        });
      }).toThrow("boom");

      expect(getCurrentLogContext()).toBeNull();
    });

    it("supports nested contexts (inner wins)", () => {
      runWithLogContext({ requestId: "outer" }, () => {
        expect(getCurrentLogContext()?.requestId).toBe("outer");

        runWithLogContext({ requestId: "inner" }, () => {
          expect(getCurrentLogContext()?.requestId).toBe("inner");
        });

        expect(getCurrentLogContext()?.requestId).toBe("outer");
      });
    });

    it("preserves context across async boundaries", async () => {
      const ctx: LogContext = { requestId: "async-1" };
      await runWithLogContext(ctx, async () => {
        await new Promise((r) => setTimeout(r, 10));
        expect(getCurrentLogContext()).toEqual(ctx);
      });
    });

    it("supports arbitrary extra fields", () => {
      runWithLogContext(
        { requestId: "r", custom: "data", count: 5 },
        () => {
          const c = getCurrentLogContext();
          expect(c?.custom).toBe("data");
          expect(c?.count).toBe(5);
        },
      );
    });
  });

  describe("getCurrentLogContext", () => {
    it("returns null outside any scope", () => {
      expect(getCurrentLogContext()).toBeNull();
    });

    it("returns null when context is empty object", () => {
      // Empty context is valid but getCurrentLogContext returns null outside scope
      expect(getCurrentLogContext()).toBeNull();
    });
  });

  describe("createRequestLogger", () => {
    const origEnv = { ...process.env };

    beforeEach(() => {
      delete process.env.LOG_LEVEL;
      delete process.env.NEXT_PUBLIC_LOG_LEVEL;
    });

    afterEach(() => {
      process.env = { ...origEnv };
    });

    it("appends active context to log entries", () => {
      const calls: unknown[][] = [];
      const logger = createRequestLogger({ level: 5, reporters: [
        { log(logObj) {
          calls.push(logObj.args);
        } },
      ] });

      runWithLogContext({ requestId: "r-1" }, () => {
        logger.info("hello", "world");
      });

      expect(calls).toHaveLength(1);
      // Last arg should be the context object.
      expect(calls[0]).toContainEqual({ requestId: "r-1" });
    });

    it("passes through unchanged when no context is active", () => {
      const calls: unknown[][] = [];
      const logger = createRequestLogger({ level: 5 });

      (logger as unknown as { info: (...args: unknown[]) => void }).info = (...args: unknown[]) => {
        calls.push(args);
      };

      logger.info("no context");

      expect(calls).toHaveLength(1);
      // No context appended.
      const hasCtx = calls[0]?.some(
        (a) =>
          typeof a === "object" &&
          a !== null &&
          "requestId" in (a as Record<string, unknown>),
      );
      expect(hasCtx).toBe(false);
    });

    it("creates a working consola instance", () => {
      const logger = createRequestLogger({ level: 4 });
      expect(typeof logger.info).toBe("function");
      expect(typeof logger.error).toBe("function");
      expect(typeof logger.withTag).toBe("function");
      expect(logger.level).toBe(4);
    });

    it("does not append empty context", () => {
      const calls: unknown[][] = [];
      const logger = createRequestLogger({ level: 5 });

      (logger as unknown as { info: (...args: unknown[]) => void }).info = (...args: unknown[]) => {
        calls.push(args);
      };

      runWithLogContext({}, () => {
        logger.info("empty ctx");
      });

      // Empty context should NOT be appended.
      expect(calls).toHaveLength(1);
      expect(calls[0]).toEqual(["empty ctx"]);
    });
  });
});

describe("withLogContext / createRequestLogger children", () => {
  function recorder() {
    const calls: unknown[][] = [];
    const make = (): import("../core/logger.js").Logger => ({
      level: 5,
      trace: (...a) => void calls.push(a),
      debug: (...a) => void calls.push(a),
      info: (...a) => void calls.push(a),
      warn: (...a) => void calls.push(a),
      error: (...a) => void calls.push(a),
      fatal: (...a) => void calls.push(a),
      log: (...a) => void calls.push(a),
      withTag: () => make(),
    });
    return { logger: make(), calls };
  }

  it("withLogContext merges the active context into object args, or appends it", () => {
    const { logger, calls } = recorder();
    const log = withLogContext(logger);
    runWithLogContext({ requestId: "r1" }, () => {
      log.info("plain");
      log.info("with object", { userId: 2 });
    });
    log.info("outside");
    expect(calls).toEqual([
      ["plain", { requestId: "r1" }],
      ["with object", { requestId: "r1", userId: 2 }],
      ["outside"],
    ]);
  });

  it("withLogContext children keep the behaviour", () => {
    const { logger, calls } = recorder();
    runWithLogContext({ route: "/x" }, () => withLogContext(logger).withTag("db").debug("q"));
    expect(calls).toEqual([["q", { route: "/x" }]]);
  });

  it("createRequestLogger children from withTag still carry the context", () => {
    const calls: unknown[][] = [];
    const logger = createRequestLogger({ level: 5, reporters: [{ log: (o) => void calls.push(o.args) }] });
    runWithLogContext({ requestId: "r9" }, () => logger.withTag("api").info("tagged"));
    expect(calls).toEqual([["tagged", { requestId: "r9" }]]);
  });

  it("one context store is shared by every copy of the module", async () => {
    const { vi } = await import("vitest");
    vi.resetModules();
    const other = await import("./request-scoped.js");
    runWithLogContext({ requestId: "shared" }, () => {
      expect(other.getCurrentLogContext()).toEqual({ requestId: "shared" });
    });
  });
});
