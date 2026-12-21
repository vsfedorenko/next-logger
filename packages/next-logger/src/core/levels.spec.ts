import { afterEach, describe, expect, it } from "vitest";
import { clampLevel, levelName, parseLevel, LEVEL_TO_NAME } from "./levels.js";
import { resolveFormat, resolveLevel } from "./env.js";
import { defaultConsolaOptions, mergeConsolaOptions } from "./defaults.js";

describe("core/levels", () => {
  it("clamps to [0, 5], including the sentinels and NaN", () => {
    expect([-Infinity, -1, 0, 2.9, 5, 99, Infinity, Number.NaN].map(clampLevel)).toEqual([0, 0, 0, 2, 5, 5, 5, 0]);
  });

  it("parses numbers and consola names", () => {
    expect(parseLevel("4")).toBe(4);
    expect(parseLevel(" DEBUG ")).toBe(4);
    expect(parseLevel("silent")).toBe(-Infinity);
    expect(parseLevel("999")).toBe(5);
    expect(parseLevel("loud")).toBeUndefined();
    expect(parseLevel("")).toBeUndefined();
    expect(parseLevel(undefined)).toBeUndefined();
  });

  it("names levels with the most common name", () => {
    expect(LEVEL_TO_NAME[0]).toBe("error");
    expect(LEVEL_TO_NAME[3]).toBe("info");
    expect(levelName(4)).toBe("debug");
    expect(levelName(42)).toBe("trace");
  });
});

describe("core/env and defaults", () => {
  const keys = ["LOG_LEVEL", "NEXT_PUBLIC_LOG_LEVEL", "LOG_FORMAT", "NEXT_PUBLIC_LOG_FORMAT"] as const;
  const saved = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
  afterEach(() => {
    for (const k of keys) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  });

  it("skips an unparseable LOG_LEVEL in favour of NEXT_PUBLIC_LOG_LEVEL", () => {
    process.env.LOG_LEVEL = "loud";
    process.env.NEXT_PUBLIC_LOG_LEVEL = "warn";
    expect(resolveLevel()).toBe(1);
  });

  it("an empty LOG_FORMAT falls through to NEXT_PUBLIC_LOG_FORMAT", () => {
    process.env.LOG_FORMAT = "";
    process.env.NEXT_PUBLIC_LOG_FORMAT = " JSON ";
    expect(resolveFormat()).toBe("json");
  });

  it("defaultConsolaOptions reads the level when it is read, not when imported", () => {
    process.env.LOG_LEVEL = "debug";
    expect(defaultConsolaOptions.level).toBe(4);
    process.env.LOG_LEVEL = "error";
    expect({ ...defaultConsolaOptions }.level).toBe(0);
  });

  it("mergeConsolaOptions merges formatOptions one level deep", () => {
    expect(mergeConsolaOptions({ formatOptions: { date: false } }).formatOptions).toEqual({
      date: false,
      compact: false,
    });
  });
});
