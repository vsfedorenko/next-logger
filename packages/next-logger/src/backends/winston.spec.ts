import { describe, expect, it } from "vitest";
import {
  createWinstonBackend,
  registerWinstonBackend,
  wrapWinston,
  winstonLabelToConsola,
} from "./winston.js";
import { getBackend, hasBackend } from "../core/backend.js";

/**
 * Winston backend adapter tests.
 *
 * `winston` is an optional peer dependency and is NOT installed in this repo's
 * dev tree. We test:
 * - Pure level-mapping functions (no winston required).
 * - wrapWinston with a mock winston instance (no winston required).
 * - The adapter throws a clear error when winston is not installed.
 * - Registration works.
 *
 * The mock winston instance satisfies the internal WinstonLogger interface.
 */

/** The inner mock winston logger shape. */
interface MockWinstonInner {
  level: string;
  error(...args: unknown[]): void;
  warn(...args: unknown[]): void;
  info(...args: unknown[]): void;
  debug(...args: unknown[]): void;
  verbose(...args: unknown[]): void;
  child(options: Record<string, unknown>): MockWinstonInner;
}

/** Wrapper returned by makeMockWinston — carries the mock + captured calls. */
interface MockWinston {
  winston: MockWinstonInner;
  calls: { level: string; args: unknown[] }[];
}

/** A minimal mock winston logger for testing wrapWinston. */
function makeMockWinston(level: string = "info"): MockWinston {
  const calls: { level: string; args: unknown[] }[] = [];
  const winston: MockWinstonInner = {
    level,
    error(...args: unknown[]) {
      calls.push({ level: "error", args });
    },
    warn(...args: unknown[]) {
      calls.push({ level: "warn", args });
    },
    info(...args: unknown[]) {
      calls.push({ level: "info", args });
    },
    debug(...args: unknown[]) {
      calls.push({ level: "debug", args });
    },
    verbose(...args: unknown[]) {
      calls.push({ level: "verbose", args });
    },
    child(_options: Record<string, unknown>) {
      return makeMockWinston(level).winston;
    },
  };
  return { winston, calls };
}

describe("winstonLabelToConsola", () => {
  it("maps winston error → 0", () => {
    expect(winstonLabelToConsola("error")).toBe(0);
  });

  it("maps winston warn → 1", () => {
    expect(winstonLabelToConsola("warn")).toBe(1);
  });

  it("maps winston info → 3", () => {
    expect(winstonLabelToConsola("info")).toBe(3);
  });

  it("maps winston debug → 4", () => {
    expect(winstonLabelToConsola("debug")).toBe(4);
  });

  it("maps winston verbose → 5", () => {
    expect(winstonLabelToConsola("verbose")).toBe(5);
  });

  it("defaults unknown labels to 3", () => {
    expect(winstonLabelToConsola("unknown")).toBe(3);
  });
});

describe("wrapWinston", () => {
  it("returns a Logger with all required methods", () => {
    const { winston } = makeMockWinston();
    const logger = wrapWinston(winston);
    expect(typeof logger.level).toBe("number");
    expect(typeof logger.trace).toBe("function");
    expect(typeof logger.debug).toBe("function");
    expect(typeof logger.info).toBe("function");
    expect(typeof logger.warn).toBe("function");
    expect(typeof logger.error).toBe("function");
    expect(typeof logger.fatal).toBe("function");
    expect(typeof logger.log).toBe("function");
    expect(typeof logger.withTag).toBe("function");
  });

  it("exposes level as consola numeric (reverse-mapped from winston level label)", () => {
    const { winston: winstonInfo } = makeMockWinston("info");
    expect(wrapWinston(winstonInfo).level).toBe(3);

    const { winston: winstonDebug } = makeMockWinston("debug");
    expect(wrapWinston(winstonDebug).level).toBe(4);

    const { winston: winstonWarn } = makeMockWinston("warn");
    expect(wrapWinston(winstonWarn).level).toBe(1);

    const { winston: winstonVerbose } = makeMockWinston("verbose");
    expect(wrapWinston(winstonVerbose).level).toBe(5);
  });

  it("info() calls winston.info", () => {
    const { winston, calls } = makeMockWinston();
    const logger = wrapWinston(winston);
    logger.info("hello");
    expect(calls).toHaveLength(1);
    expect(calls[0].level).toBe("info");
    expect(calls[0].args).toContain("hello");
  });

  it("error() calls winston.error", () => {
    const { winston, calls } = makeMockWinston();
    const logger = wrapWinston(winston);
    logger.error("boom");
    expect(calls[0].level).toBe("error");
  });

  it("warn() calls winston.warn", () => {
    const { winston, calls } = makeMockWinston();
    const logger = wrapWinston(winston);
    logger.warn("careful");
    expect(calls[0].level).toBe("warn");
  });

  it("debug() calls winston.debug", () => {
    const { winston, calls } = makeMockWinston();
    const logger = wrapWinston(winston);
    logger.debug("dbg");
    expect(calls[0].level).toBe("debug");
  });

  it("trace() calls winston.verbose", () => {
    const { winston, calls } = makeMockWinston();
    const logger = wrapWinston(winston);
    logger.trace("tr");
    expect(calls[0].level).toBe("verbose");
  });

  it("fatal() calls winston.error", () => {
    const { winston, calls } = makeMockWinston();
    const logger = wrapWinston(winston);
    logger.fatal("fatal");
    expect(calls[0].level).toBe("error");
  });

  it("log() maps to winston.info (winston has no 'log' level)", () => {
    const { winston, calls } = makeMockWinston();
    const logger = wrapWinston(winston);
    logger.log("msg");
    expect(calls[0].level).toBe("info");
  });

  it("passes multiple args through verbatim to winston", () => {
    const { winston, calls } = makeMockWinston();
    const logger = wrapWinston(winston);
    logger.info("hello", "world", { key: "value" });
    expect(calls[0].args).toEqual(["hello", "world", { key: "value" }]);
  });

  it("passes object args through verbatim", () => {
    const { winston, calls } = makeMockWinston();
    const logger = wrapWinston(winston);
    const obj = { key: "value" };
    logger.info(obj);
    expect(calls[0].args).toEqual([obj]);
  });

  it("passes Error args through verbatim", () => {
    const { winston, calls } = makeMockWinston();
    const logger = wrapWinston(winston);
    const err = new Error("boom");
    logger.error(err);
    expect(calls[0].args).toEqual([err]);
  });

  it("withTag returns a child Logger", () => {
    const { winston } = makeMockWinston();
    const logger = wrapWinston(winston);
    const child = logger.withTag("my-tag");
    expect(typeof child.info).toBe("function");
    expect(child).not.toBe(logger);
  });

  it("withTag child is a valid Logger", () => {
    const { winston } = makeMockWinston();
    const logger = wrapWinston(winston);
    const child = logger.withTag("child");
    // Calling a method on the child should not throw and the child should be
    // a functional Logger (the child delegates to a winston.child() instance).
    expect(() => child.info("from child")).not.toThrow();
    expect(typeof child.error).toBe("function");
    expect(typeof child.withTag).toBe("function");
  });
});

describe("createWinstonBackend", () => {
  it("returns a factory function", () => {
    const factory = createWinstonBackend();
    expect(typeof factory).toBe("function");
  });
});

// "winston is not installed" behaviour lives in ./missing-peers.spec.ts:
// the monorepo root hoists winston (an e2e fixture dependency), so absence
// must be exercised against the built package in a sandbox.

describe("registerWinstonBackend", () => {
  it("registers the backend under name 'winston'", () => {
    registerWinstonBackend();
    expect(hasBackend("winston")).toBe(true);
    const adapter = getBackend("winston");
    expect(typeof adapter).toBe("function");
  });

  it("is idempotent", () => {
    registerWinstonBackend();
    registerWinstonBackend();
    expect(hasBackend("winston")).toBe(true);
  });
});

describe("createWinstonBackend — logger resolution (injected winston)", () => {
  function fakeWinston(registered: string[] = [], extra: Record<string, unknown> = {}) {
    const made: Array<Record<string, unknown>> = [];
    const logger = (name: string) => ({
      name,
      level: "info",
      info: () => {},
      warn: () => {},
      error: () => {},
      debug: () => {},
      verbose: () => {},
      child: () => logger(`${name}/child`),
    });
    const module = {
      createLogger: (options: Record<string, unknown>) => {
        made.push(options);
        return logger("created");
      },
      loggers: {
        has: (id: string) => registered.includes(id),
        // Like winston: get() CREATES a logger for an unknown id.
        get: (id: string) => logger(registered.includes(id) ? id : `auto:${id}`),
      },
      ...extra,
    };
    return { module, made };
  }

  it("uses the container logger named by backendOptions.logger", () => {
    const { module } = fakeWinston(["app"]);
    const adapter = createWinstonBackend(() => module);
    expect(() => adapter({ logger: "app" })).not.toThrow();
  });

  it("fails on an unknown container id instead of using an auto-created empty logger", () => {
    const { module } = fakeWinston(["app"]);
    expect(() => createWinstonBackend(() => module)({ logger: "missing" })).toThrow(
      /logger="missing" does not exist in winston.loggers/,
    );
  });

  it("builds a logger when transports / format / silent are given", () => {
    const { module, made } = fakeWinston();
    createWinstonBackend(() => module)({ silent: true });
    expect(made).toEqual([{ silent: true }]);
  });

  it("falls back to the container's default logger, then to winston.configure()'s", () => {
    expect(() => createWinstonBackend(() => fakeWinston(["default"]).module)({})).not.toThrow();
    const configured = { info: () => {}, level: "warn", child: () => configured };
    const { module } = fakeWinston([], { log: configured });
    expect(createWinstonBackend(() => module)({}).level).toBe(1);
  });

  it("throws when no logger can be resolved", () => {
    expect(() => createWinstonBackend(() => fakeWinston().module)({})).toThrow(
      /could not resolve a winston logger/,
    );
  });

  it("applies backendOptions.level", () => {
    const logger = createWinstonBackend(() => fakeWinston(["app"]).module)({ logger: "app", level: "debug" });
    expect(logger.level).toBe(4);
  });

  it("explains how to install winston when it is missing", () => {
    const adapter = createWinstonBackend(() => {
      throw new Error("Cannot find module 'winston'");
    });
    expect(() => adapter({})).toThrow(/requires the "winston" package\. Install it: npm install winston/);
  });
});
