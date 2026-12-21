import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import consolaBase from "consola";
import type { Logger } from "../core/backend.js";
import { runInPipeline } from "../core/guard.js";
import { OWN_OUTPUT, captureStreams, parseLine, releaseStreams } from "./capture.js";
import { patchConsole, unpatchConsole } from "./console.js";

/**
 * The stream capture contract:
 * - one write() is one entry, classified by its first line;
 * - partial lines are held until their newline (or a short timeout);
 * - redraws and blank lines are not logged;
 * - the logger's own output never re-enters the capture (the guard), even in
 *   consola's non-TTY format, which the 0.9 capture logged twice;
 * - the write callback still fires; installs replace each other.
 */

type Call = [level: string, tag: string, message: string];

function recordingLogger(): Logger & { calls: Call[] } {
  const calls: Call[] = [];
  const make = (tag: string): Logger => {
    const at = (level: string) => (message: string) => void calls.push([level, tag, message]);
    return {
      level: 5,
      trace: at("trace"),
      debug: at("debug"),
      info: at("info"),
      warn: at("warn"),
      error: at("error"),
      fatal: at("fatal"),
      log: at("log"),
      withTag: (t: string) => make(t),
    };
  };
  return Object.assign(make(""), { calls });
}

describe("patches/capture — parseLine", () => {
  it("tags Next.js markers as next.js", () => {
    expect(parseLine("▲ Next.js 16.3.2 (Turbopack)", "stdout")).toMatchObject({ level: "info", tag: "next.js" });
    expect(parseLine("✓ Ready in 770ms", "stdout").tag).toBe("next.js");
    expect(parseLine("ℹ ✓ Compiled in 270ms", "stdout").tag).toBe("next.js");
    expect(parseLine("○ Compiling / ...", "stdout").tag).toBe("next.js");
  });

  it("maps ⚠ to warn and ⨯ / ✗ to error", () => {
    expect(parseLine("⚠ Invalid next.config", "stdout").level).toBe("warn");
    expect(parseLine("✗ build failed", "stdout").level).toBe("error");
    expect(parseLine("⨯ GET /api/hook 500", "stdout")).toMatchObject({ level: "error", tag: "next.js" });
  });

  it("derives the level of a request log from its status", () => {
    expect(parseLine("GET / 200 in 716ms (next.js: 330ms)", "stdout").level).toBe("info");
    expect(parseLine("GET /api/x 404 in 5ms", "stdout").level).toBe("warn");
    expect(parseLine("POST /api/hook 500 in 12ms", "stdout").level).toBe("error");
  });

  it("raises the level for ERROR / Error: / WARN prefixes", () => {
    expect(parseLine("[console 6:12:32 PM]  ERROR  [browser] boom", "stdout").level).toBe("error");
    expect(parseLine("TypeError: x is not a function", "stdout").level).toBe("error");
    expect(parseLine("Warning: deprecated", "stdout").level).toBe("warn");
  });

  it("unknown shapes still get a shape — never dropped", () => {
    expect(parseLine("some brand new next 17 shape", "stdout")).toMatchObject({ level: "info", tag: "stdout" });
    expect(parseLine("raw failure text", "stderr")).toMatchObject({ level: "error", tag: "stderr" });
  });

  it("recognises formatted pipeline output (second line of defence)", () => {
    for (const own of [
      "[console] \u2139 hello",
      "7:12:32 PM [next.js] x",
      "ERROR  [next.js] x",
      "[info] [console] hello", // consola basic reporter, non-TTY
      "[warn] careful",
      '{"level":30,"time":1,"msg":"ndjson"}',
      '{"level":"info","tag":"console","msg":"x"}',
    ]) {
      expect(OWN_OUTPUT.test(own), own).toBe(true);
    }
    for (const foreign of ["GET / 200 in 716ms", "[MDX] generated files in 10ms", "\u25b2 Next.js 16.3.2"]) {
      expect(OWN_OUTPUT.test(foreign), foreign).toBe(false);
    }
  });
});

describe("patches/capture — captureStreams", () => {
  let logger: ReturnType<typeof recordingLogger>;
  let realWrites: string[];
  let restoreWrite: () => void;

  beforeEach(() => {
    // Replace the REAL write underneath the hook so nothing reaches the
    // terminal and pass-through output is observable.
    realWrites = [];
    const original = process.stdout.write;
    process.stdout.write = ((chunk: string | Uint8Array) => {
      realWrites.push(String(chunk));
      return true;
    }) as typeof process.stdout.write;
    restoreWrite = () => {
      process.stdout.write = original;
    };
    logger = recordingLogger();
    captureStreams(logger);
  });

  afterEach(() => {
    releaseStreams();
    restoreWrite();
    vi.useRealTimers();
  });

  it("logs a complete line instead of writing it", () => {
    process.stdout.write("GET / 200 in 716ms\n");
    process.stdout.write("hello from app\n");
    expect(logger.calls).toEqual([
      ["info", "next.js", "GET / 200 in 716ms"],
      ["info", "stdout", "hello from app"],
    ]);
    expect(realWrites).toEqual([]);
  });

  it("keeps a multi-line write together as one entry", () => {
    process.stdout.write("TypeError: boom\n    at handler (route.ts:3:9)\n    at next (server.js:1:1)\n");
    expect(logger.calls).toEqual([
      ["error", "stdout", "TypeError: boom\n    at handler (route.ts:3:9)\n    at next (server.js:1:1)"],
    ]);
  });

  it("holds a partial line until its newline arrives", () => {
    process.stdout.write("partial without newline");
    expect(logger.calls).toHaveLength(0);
    expect(realWrites).toEqual([]);
    process.stdout.write(" continued\n");
    expect(logger.calls).toEqual([["info", "stdout", "partial without newline continued"]]);
  });

  it("logs a dangling partial line after a short delay", () => {
    vi.useFakeTimers();
    process.stdout.write("no newline ever");
    vi.advanceTimersByTime(100);
    expect(logger.calls).toEqual([["info", "stdout", "no newline ever"]]);
  });

  it("passes redraws (carriage returns, bare control codes) straight through", () => {
    process.stdout.write("\r⠋ compiling");
    process.stdout.write("\u001b[2K");
    expect(logger.calls).toHaveLength(0);
    expect(realWrites).toEqual(["\r⠋ compiling", "\u001b[2K"]);
  });

  it("drops blank lines and strips ANSI colours from messages", () => {
    process.stdout.write("\n");
    process.stdout.write("\u001b[32m✓\u001b[39m Ready\n");
    expect(logger.calls).toEqual([["info", "next.js", "✓ Ready"]]);
  });

  it("passes writes made inside the pipeline straight through (no loop)", () => {
    runInPipeline(() => process.stdout.write("[info] [console] formatted by the logger\n"));
    expect(logger.calls).toHaveLength(0);
    expect(realWrites).toEqual(["[info] [console] formatted by the logger\n"]);
  });

  it("passes already-formatted output through even outside the guard", () => {
    process.stdout.write('{"level":"info","msg":"from an async reporter"}\n');
    expect(logger.calls).toHaveLength(0);
    expect(realWrites).toEqual(['{"level":"info","msg":"from an async reporter"}\n']);
  });

  it("fires the write callback (asynchronously, like a real stream)", async () => {
    let fired = 0;
    process.stdout.write("consumed with callback\n", () => void fired++);
    process.stdout.write("consumed with callback\n", "utf8", () => void fired++);
    expect(fired).toBe(0);
    await new Promise((resolve) => process.nextTick(resolve));
    expect(fired).toBe(2);
  });

  it("decodes Buffer and Uint8Array chunks", () => {
    process.stdout.write(Buffer.from("from a buffer\n"));
    process.stdout.write(new TextEncoder().encode("from bytes\n"));
    expect(logger.calls.map((c) => c[2])).toEqual(["from a buffer", "from bytes"]);
  });

  it("a second install replaces the first (no stacked hooks)", () => {
    const second = recordingLogger();
    captureStreams(second);
    process.stdout.write("once\n");
    expect(logger.calls).toHaveLength(0);
    expect(second.calls).toEqual([["info", "stdout", "once"]]);
  });

  it("releaseStreams restores the original write", () => {
    releaseStreams();
    process.stdout.write("raw again\n");
    expect(logger.calls).toHaveLength(0);
    expect(realWrites).toEqual(["raw again\n"]);
  });

  it("writes falling back to raw output when the logger throws", () => {
    releaseStreams();
    const broken = recordingLogger();
    broken.info = () => {
      throw new Error("reporter exploded");
    };
    captureStreams({ ...broken, withTag: () => broken });
    expect(() => process.stdout.write("not lost\n")).not.toThrow();
    expect(realWrites).toEqual(["not lost\n"]);
  });
});

describe("patches/capture — with the real console patch and consola (regression)", () => {
  // 0.9.x: in a non-TTY (containers, CI), consola prints "[info] [console] x";
  // the capture did not recognise that as its own output and logged every
  // console.log a second time as "[stdout] …", one entry per line.
  let out: string[];
  let restore: () => void;

  beforeEach(() => {
    out = [];
    const original = process.stdout.write;
    process.stdout.write = ((chunk: string | Uint8Array) => {
      out.push(String(chunk));
      return true;
    }) as typeof process.stdout.write;
    restore = () => {
      process.stdout.write = original;
    };
  });

  afterEach(() => {
    unpatchConsole();
    releaseStreams();
    restore();
  });

  it("prints each console.log exactly once, multi-line objects included", () => {
    const consola = consolaBase.create({ level: 3, stdout: process.stdout });
    captureStreams(consola as unknown as Logger);
    patchConsole(consola as unknown as Logger);
    console.log("hello", { a: 1, b: { c: 2 } });
    const text = out.join("");
    expect(text.match(/hello/g)).toHaveLength(1);
    expect(text).not.toContain("[stdout]");
  });
});

describe("patches/capture — late output from the logger", () => {
  afterEach(() => {
    unpatchConsole();
    releaseStreams();
  });

  it("consola's throttled 'repeated' line is not captured again", async () => {
    const { createConsolaLogger } = await import("../backends/consola.js");
    const out: string[] = [];
    const original = process.stdout.write;
    process.stdout.write = ((chunk: string | Uint8Array) => {
      out.push(String(chunk));
      return true;
    }) as typeof process.stdout.write;
    try {
      const logger = createConsolaLogger({ throttle: 20, throttleMin: 2 }) as unknown as Logger;
      captureStreams(logger);
      patchConsole(logger);
      for (let i = 0; i < 6; i++) console.log("same line");
      await new Promise((resolve) => setTimeout(resolve, 80));
    } finally {
      unpatchConsole();
      releaseStreams();
      process.stdout.write = original;
    }
    const text = out.join("");
    expect(text).toMatch(/repeated/);
    expect(text).not.toContain("[stdout]");
  });

  it("recognises consola's ASCII info glyph as its own output", () => {
    expect(OWN_OUTPUT.test("[console] i hello")).toBe(true);
    expect(OWN_OUTPUT.test("[browser] items loaded")).toBe(false);
  });
});
