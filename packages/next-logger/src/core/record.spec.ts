import { describe, expect, it } from "vitest";
import {
  applyPlaceholders,
  isPlainObject,
  serializeError,
  splitLogArgs,
  toJsonSafe,
  toRecord,
} from "./record.js";

describe("core/record — serializeError", () => {
  it("keeps name, message, stack and own fields such as code", () => {
    const err = Object.assign(new TypeError("bad input"), { code: "E_BAD", status: 400 });
    const out = serializeError(err);
    expect(out).toMatchObject({ name: "TypeError", message: "bad input", code: "E_BAD", status: 400 });
    expect(out.stack).toContain("bad input");
  });

  it("follows the cause chain", () => {
    const err = new Error("outer", { cause: new Error("inner", { cause: "root reason" }) });
    expect(serializeError(err).cause).toMatchObject({
      name: "Error",
      message: "inner",
      cause: "root reason",
    });
  });

  it("bounds a self-referencing cause chain", () => {
    const err = new Error("loop");
    (err as { cause?: unknown }).cause = err;
    expect(() => JSON.stringify(serializeError(err))).not.toThrow();
  });

  it("serialises AggregateError.errors", () => {
    const agg = new AggregateError([new Error("a"), "b"], "many");
    expect(serializeError(agg).errors).toEqual([expect.objectContaining({ message: "a" }), "b"]);
  });
});

describe("core/record — toJsonSafe", () => {
  it("makes every value JSON-safe", () => {
    const value = {
      big: 10n,
      date: new Date("2026-01-01T00:00:00.000Z"),
      bad: new Date("nope"),
      re: /x/g,
      fn: function named() {},
      sym: Symbol("s"),
      nan: Number.NaN,
      map: new Map([["k", 1]]),
      set: new Set([1, 2]),
      bytes: new Uint8Array(3),
      err: new Error("boom"),
      nested: { ok: true },
    };
    expect(toJsonSafe(value)).toMatchObject({
      big: "10",
      date: "2026-01-01T00:00:00.000Z",
      bad: "Invalid Date",
      re: "/x/g",
      fn: "[Function: named]",
      sym: "Symbol(s)",
      nan: "NaN",
      map: { k: 1 },
      set: [1, 2],
      bytes: "[Uint8Array (3 bytes)]",
      err: { name: "Error", message: "boom" },
      nested: { ok: true },
    });
  });

  it("marks real cycles but not repeated siblings", () => {
    const shared = { id: 1 };
    const cyclic: Record<string, unknown> = { shared, again: shared };
    cyclic.self = cyclic;
    expect(toJsonSafe(cyclic)).toEqual({ shared: { id: 1 }, again: { id: 1 }, self: "[Circular]" });
  });

  it("uses toJSON and survives one that throws", () => {
    expect(toJsonSafe({ toJSON: () => "custom" })).toBe("custom");
    expect(
      toJsonSafe({
        toJSON: () => {
          throw new Error("no");
        },
      }),
    ).toBe("[Unserializable]");
  });
});

describe("core/record — applyPlaceholders", () => {
  it("substitutes like console.log does", () => {
    expect(applyPlaceholders(["%s took %dms (%i%%)", "build", 12.7, 99.9, "extra"])).toEqual([
      "build took 12.7ms (99%)",
      "extra",
    ]);
    expect(applyPlaceholders(["%o and %j", { a: 1 }, [1]])).toEqual(['{"a":1} and [1]']);
    expect(applyPlaceholders(["%c styled", "color: red"])).toEqual([" styled"]);
  });

  it("leaves unmatched placeholders and placeholder-free input alone", () => {
    expect(applyPlaceholders(["%s and %s", "one"])).toEqual(["one and %s"]);
    expect(applyPlaceholders(["no placeholders", 1])).toEqual(["no placeholders", 1]);
    expect(applyPlaceholders([{ a: 1 }, "%s"])).toEqual([{ a: 1 }, "%s"]);
  });
});

describe("core/record — toRecord", () => {
  it("joins every primitive into the message, wherever it appears", () => {
    const meta = { id: 1 };
    expect(toRecord(["saved", meta, "in", 3, "ms"])).toEqual({
      message: "saved in 3 ms",
      data: [meta],
      errors: [],
    });
  });

  it("adds an error's message to the text and keeps the error as data", () => {
    const err = new Error("boom");
    expect(toRecord(["request failed:", err])).toEqual({
      message: "request failed: boom",
      data: [err],
      errors: [err],
    });
  });

  it("skips empty strings but keeps null, undefined, 0 and false", () => {
    expect(toRecord(["", null, undefined, 0, false]).message).toBe("null undefined 0 false");
  });
});

describe("core/record — splitLogArgs", () => {
  it("keys structured args by position and honours custom error shapes", () => {
    const out = splitLogArgs(
      { message: "head", args: ["a", { x: 1 }, new Error("e")] },
      { errorKey: (i) => `e${i}`, serializeError: (e) => ({ m: e.message }) },
    );
    expect(out).toEqual({ messageParts: ["head", "a"], structured: { arg_1: { x: 1 }, e2: { m: "e" } } });
  });
});

describe("core/record — isPlainObject", () => {
  it("accepts {} and null-prototype objects only", () => {
    expect(isPlainObject({})).toBe(true);
    expect(isPlainObject(Object.create(null))).toBe(true);
    expect(isPlainObject([])).toBe(false);
    expect(isPlainObject(new Date())).toBe(false);
    expect(isPlainObject(null)).toBe(false);
  });
});
