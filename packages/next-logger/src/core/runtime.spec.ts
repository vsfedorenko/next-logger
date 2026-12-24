import { afterEach, describe, expect, it } from "vitest";
import { isEdgeRuntime, nodeStream } from "./runtime.js";

const g = globalThis as { EdgeRuntime?: unknown };

describe("runtime detection", () => {
  afterEach(() => {
    delete g.EdgeRuntime;
  });

  it("is Node.js by default", () => {
    expect(isEdgeRuntime()).toBe(false);
    expect(nodeStream("stdout")).toBe(process.stdout);
    expect(nodeStream("stderr")).toBe(process.stderr);
  });

  it("detects the Edge Runtime and hides the Node streams there", () => {
    g.EdgeRuntime = "edge-runtime";
    expect(isEdgeRuntime()).toBe(true);
    expect(nodeStream("stdout")).toBeUndefined();
    expect(nodeStream("stderr")).toBeUndefined();
  });

  it("ignores a non-string EdgeRuntime global", () => {
    g.EdgeRuntime = {};
    expect(isEdgeRuntime()).toBe(false);
  });
});
