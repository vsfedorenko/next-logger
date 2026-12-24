import { describe, expect, it } from "vitest";
import { main, type CliIo } from "./next-logger.js";

function io(input: string, env: Record<string, string | undefined> = {}, isTTY = false) {
  let stdout = "";
  let stderr = "";
  const value: CliIo = {
    stdin: (async function* () {
      yield input;
    })(),
    stdout: { write: (c: string) => (stdout += c), isTTY },
    stderr: { write: (c: string) => (stderr += c) },
    env,
  };
  return { value, out: () => stdout, err: () => stderr };
}

const LINES = '{"level":"info","tag":"console","msg":"a"}\n{"level":"error","tag":"app","msg":"b"}\nplain\n';

describe("next-logger CLI", () => {
  it("pretty-prints stdin with or without the pretty subcommand", async () => {
    for (const argv of [["pretty", "--no-time"], ["--no-time"]]) {
      const t = io(LINES);
      expect(await main(argv, t.value)).toBe(0);
      expect(t.out()).toBe("INFO  [console] a\nERROR [app] b\nplain\n");
    }
  });

  it("filters by --level and --tag (also as --flag=value)", async () => {
    const level = io(LINES);
    expect(await main(["--level", "error", "--no-time"], level.value)).toBe(0);
    expect(level.out()).toBe("ERROR [app] b\nplain\n");
    const tag = io(LINES);
    expect(await main(["--tag=console", "--no-time"], tag.value)).toBe(0);
    expect(tag.out()).toBe("INFO  [console] a\nplain\n");
  });

  it("colours a TTY unless NO_COLOR is set; --color and FORCE_COLOR force it", async () => {
    const tty = io(LINES, {}, true);
    await main(["--no-time"], tty.value);
    expect(tty.out()).toContain("\u001b[");
    const noColor = io(LINES, { NO_COLOR: "1" }, true);
    await main(["--no-time"], noColor.value);
    expect(noColor.out()).not.toContain("\u001b[");
    const forced = io(LINES, { FORCE_COLOR: "1" });
    await main(["--no-time"], forced.value);
    expect(forced.out()).toContain("\u001b[");
    const flag = io(LINES);
    await main(["--color", "--no-time"], flag.value);
    expect(flag.out()).toContain("\u001b[");
    const off = io(LINES, {}, true);
    await main(["--no-color", "--no-time"], off.value);
    expect(off.out()).not.toContain("\u001b[");
  });

  it("prints help and version", async () => {
    const help = io("");
    expect(await main(["--help"], help.value)).toBe(0);
    expect(help.out()).toContain("Usage: next-logger pretty");
    const version = io("");
    expect(await main(["-v"], version.value)).toBe(0);
    expect(version.out()).toMatch(/^\d+\.\d+\.\d+/);
  });

  it("rejects bad arguments with exit code 2", async () => {
    for (const argv of [["--level", "loud"], ["--level"], ["--tag"], ["--wat"]]) {
      const t = io("");
      expect(await main(argv, t.value)).toBe(2);
      expect(t.err()).toContain("next-logger:");
      expect(t.out()).toBe("");
    }
  });
});
