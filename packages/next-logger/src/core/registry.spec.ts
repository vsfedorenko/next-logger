import { describe, expect, it, vi } from "vitest";
import { guardedStream, inPipeline, runInPipeline } from "./guard.js";
import { internalWarn, resetInternalWarnings } from "./internal.js";

describe("core/registry — process-wide", () => {
  it("a backend registered by one copy of the module is visible to another", async () => {
    const first = await import("./backend.js");
    first.defineBackend("__shared__", () => {
      throw new Error("unused");
    });
    vi.resetModules();
    const second = await import("./backend.js");
    expect(second.hasBackend("__shared__")).toBe(true);
    second.removeBackend("__shared__");
  });
});

describe("core/guard", () => {
  it("is raised for the duration of the call, nested calls included", () => {
    expect(inPipeline()).toBe(false);
    runInPipeline(() => {
      expect(inPipeline()).toBe(true);
      runInPipeline(() => expect(inPipeline()).toBe(true));
      expect(inPipeline()).toBe(true);
    });
    expect(inPipeline()).toBe(false);
  });

  it("is lowered again when the call throws", () => {
    expect(() =>
      runInPipeline(() => {
        throw new Error("x");
      }),
    ).toThrow();
    expect(inPipeline()).toBe(false);
  });
});

describe("core/guard — guardedStream", () => {
  it("raises the guard for every write and forwards everything else", () => {
    const seen: boolean[] = [];
    const target = {
      columns: 120,
      write(chunk: string) {
        seen.push(inPipeline());
        return chunk.length > 0;
      },
      isTTY() {
        return this.columns === 120;
      },
    };
    const stream = guardedStream(target as unknown as NodeJS.WritableStream) as unknown as typeof target;
    expect(stream.write("x")).toBe(true);
    expect(seen).toEqual([true]);
    expect(inPipeline()).toBe(false);
    expect(stream.columns).toBe(120);
    expect(stream.isTTY()).toBe(true); // methods stay bound to the real stream
  });
});

describe("core/internal — internalWarn", () => {
  it("writes to stderr under the guard, once per message per minute", () => {
    resetInternalWarnings();
    const guarded: boolean[] = [];
    const write = vi.spyOn(process.stderr, "write").mockImplementation(() => {
      guarded.push(inPipeline());
      return true;
    });
    internalWarn("something odd");
    internalWarn("something odd");
    internalWarn("something else");
    expect(write.mock.calls.map((c) => String(c[0]))).toEqual([
      "@vsfedorenko/next-logger: something odd\n",
      "@vsfedorenko/next-logger: something else\n",
    ]);
    expect(guarded).toEqual([true, true]);
    write.mockRestore();
  });
});
