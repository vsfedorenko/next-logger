import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createConsoleLogger } from "./console-logger.js";

describe("createConsoleLogger", () => {
  let spies: Record<"error" | "warn" | "log" | "info" | "debug", ReturnType<typeof vi.spyOn>>;
  const saved = process.env.LOG_LEVEL;

  beforeEach(() => {
    delete process.env.LOG_LEVEL;
    spies = {
      error: vi.spyOn(console, "error").mockImplementation(() => {}),
      warn: vi.spyOn(console, "warn").mockImplementation(() => {}),
      log: vi.spyOn(console, "log").mockImplementation(() => {}),
      info: vi.spyOn(console, "info").mockImplementation(() => {}),
      debug: vi.spyOn(console, "debug").mockImplementation(() => {}),
    };
  });

  afterEach(() => {
    if (saved === undefined) delete process.env.LOG_LEVEL;
    else process.env.LOG_LEVEL = saved;
  });

  it("maps each method to a console method", () => {
    const logger = createConsoleLogger({ level: 5 });
    logger.fatal("f");
    logger.error("e");
    logger.warn("w");
    logger.log("l");
    logger.info("i", { a: 1 });
    logger.debug("d");
    logger.trace("t");
    expect(spies.error.mock.calls).toEqual([["f"], ["e"]]);
    expect(spies.warn.mock.calls).toEqual([["w"]]);
    expect(spies.log.mock.calls).toEqual([["l"]]);
    expect(spies.info.mock.calls).toEqual([["i", { a: 1 }]]);
    expect(spies.debug.mock.calls).toEqual([["d"], ["t"]]);
  });

  it("drops calls above its level (LOG_LEVEL by default)", () => {
    process.env.LOG_LEVEL = "warn";
    const logger = createConsoleLogger();
    expect(logger.level).toBe(1);
    logger.info("hidden");
    logger.debug("hidden");
    logger.warn("shown");
    expect(spies.info).not.toHaveBeenCalled();
    expect(spies.debug).not.toHaveBeenCalled();
    expect(spies.warn).toHaveBeenCalledWith("shown");
  });

  it("prefixes the tag and nests children", () => {
    const logger = createConsoleLogger({ tag: "edge" });
    logger.info("a");
    logger.withTag("auth").warn("b");
    createConsoleLogger({ level: 3 }).withTag("solo").info("c");
    expect(spies.info.mock.calls).toEqual([["[edge]", "a"], ["[solo]", "c"]]);
    expect(spies.warn.mock.calls).toEqual([["[edge:auth]", "b"]]);
  });
});
