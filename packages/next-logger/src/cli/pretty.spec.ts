import { describe, expect, it } from "vitest";
import { formatEntry, parseEntry, prettyLine, prettyStream } from "./pretty.js";

const ISO = "2026-07-12T10:00:00.000Z";

function localTime(iso: string): string {
  const d = new Date(iso);
  const p = (n: number, w = 2) => String(n).padStart(w, "0");
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}.${p(d.getMilliseconds(), 3)}`;
}

describe("parseEntry", () => {
  it("reads next-logger JSON lines", () => {
    const entry = parseEntry(
      JSON.stringify({ level: "info", type: "success", tag: "console", msg: "done", date: ISO, args: [{ id: 1 }], requestId: "r1" }),
    );
    expect(entry).toEqual({
      level: 3,
      label: "success",
      tag: "console",
      msg: "done",
      time: new Date(ISO),
      args: [{ id: 1 }],
      fields: { requestId: "r1" },
    });
  });

  it("reads pino lines (numeric levels, epoch time, pid/hostname dropped)", () => {
    const entry = parseEntry(JSON.stringify({ level: 40, time: Date.parse(ISO), pid: 1, hostname: "h", msg: "careful", userId: 7 }));
    expect(entry).toMatchObject({ level: 1, label: "warn", msg: "careful", time: new Date(ISO), fields: { userId: 7 } });
    expect(parseEntry('{"level":60,"msg":"x"}')).toMatchObject({ level: 0, label: "fatal" });
    expect(parseEntry('{"level":10,"msg":"x"}')).toMatchObject({ level: 5, label: "trace" });
  });

  it("reads winston lines (message, timestamp, npm levels)", () => {
    expect(parseEntry(JSON.stringify({ level: "http", message: "GET /", timestamp: ISO }))).toMatchObject({
      level: 3,
      label: "http",
      msg: "GET /",
      time: new Date(ISO),
    });
    expect(parseEntry('{"level":"silly","message":"x"}')).toMatchObject({ level: 5 });
    expect(parseEntry('{"level":"verbose","message":"x"}')).toMatchObject({ level: 5 });
  });

  it("ignores lines that aren't log entries", () => {
    for (const line of ["", "hello", "{not json", "[1,2]", "null", '{"msg":"no level"}', '{"level":"nope"}', '{"level":true}']) {
      expect(parseEntry(line)).toBeUndefined();
    }
  });

  it("drops an unparseable time", () => {
    expect(parseEntry('{"level":"info","date":"soon"}')?.time).toBeUndefined();
  });
});

describe("formatEntry", () => {
  it("prints time, label, tag, message, fields and args", () => {
    const entry = parseEntry(JSON.stringify({ level: "info", type: "info", tag: "console", msg: "user signed in", date: ISO, args: [{ id: 42 }], requestId: "abc" }));
    expect(formatEntry(entry!)).toBe(`${localTime(ISO)} INFO  [console] user signed in requestId=abc {"id":42}`);
  });

  it("leaves out the time with time: false and an empty tag", () => {
    const entry = parseEntry(JSON.stringify({ level: "warn", type: "warn", tag: "", msg: "low disk", date: ISO }));
    expect(formatEntry(entry!, { time: false })).toBe("WARN  low disk");
  });

  it("quotes field values that need it", () => {
    const entry = parseEntry(JSON.stringify({ level: "info", msg: "m", path: "/a b", ok: true }));
    expect(formatEntry(entry!, { time: false })).toBe('INFO  m path="/a b" ok=true');
  });

  it("prints error stacks on the lines below", () => {
    const err = { name: "Error", message: "boom", stack: "Error: boom\n    at f (a.js:1:1)" };
    const entry = parseEntry(JSON.stringify({ level: "error", type: "error", msg: "boom", args: [err] }));
    expect(formatEntry(entry!, { time: false })).toBe("ERROR boom\n    Error: boom\n        at f (a.js:1:1)");
    const pino = parseEntry(JSON.stringify({ level: 50, msg: "failed", err }));
    expect(formatEntry(pino!, { time: false })).toBe("ERROR failed\n    Error: boom\n        at f (a.js:1:1)");
  });

  it("colours the label by level when asked", () => {
    const error = formatEntry(parseEntry('{"level":"error","msg":"x"}')!, { color: true, time: false });
    expect(error).toBe("\u001b[1m\u001b[31mERROR\u001b[0m x");
    const ready = formatEntry(parseEntry('{"level":"info","type":"ready","msg":"x"}')!, { color: true, time: false });
    expect(ready).toContain("\u001b[32m");
    expect(formatEntry(parseEntry('{"level":"info","msg":"x"}')!, { time: false })).not.toContain("\u001b");
  });
});

describe("prettyLine", () => {
  it("passes non-JSON lines through unchanged", () => {
    expect(prettyLine("  ▲ Next.js 16.5.3", { level: 0 })).toBe("  ▲ Next.js 16.5.3");
  });

  it("filters by level", () => {
    expect(prettyLine('{"level":"info","msg":"x"}', { level: 1 })).toBeUndefined();
    expect(prettyLine('{"level":"warn","msg":"x"}', { level: 1, time: false })).toBe("WARN  x");
  });

  it("filters by tag", () => {
    expect(prettyLine('{"level":"info","tag":"next.js","msg":"x"}', { tag: "console" })).toBeUndefined();
    expect(prettyLine('{"level":"info","tag":"console","msg":"x"}', { tag: "console", time: false })).toBe("INFO  [console] x");
  });
});

describe("prettyStream", () => {
  async function run(chunks: (string | Uint8Array)[], options = {}) {
    let out = "";
    async function* input() {
      yield* chunks;
    }
    await prettyStream(input(), { write: (c: string) => (out += c) }, { time: false, ...options });
    return out;
  }

  it("joins lines split across chunks and handles CRLF and a missing final newline", async () => {
    const out = await run(['{"level":"info",', '"msg":"a"}\r\nplain\n{"level":"warn","msg":"b"}']);
    expect(out).toBe("INFO  a\nplain\nWARN  b\n");
  });

  it("decodes multi-byte characters split across byte chunks", async () => {
    const bytes = new TextEncoder().encode('{"level":"info","msg":"привет"}\n');
    const out = await run([bytes.slice(0, 26), bytes.slice(26)]);
    expect(out).toBe("INFO  привет\n");
  });

  it("drops filtered entries", async () => {
    expect(await run(['{"level":"debug","msg":"a"}\n{"level":"error","msg":"b"}\n'], { level: 0 })).toBe("ERROR b\n");
  });
});
