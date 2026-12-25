// Runtime smoke test for the built package: runs a small app under the
// current runtime (`node test/runtime-smoke.cjs`, `bun test/runtime-smoke.cjs`)
// and checks what reaches its stdout/stderr. CI runs it under Bun; the unit
// tests already cover Node.js.
/* global Bun */
"use strict";

const { spawnSync } = require("node:child_process");
const assert = require("node:assert/strict");
const path = require("node:path");

const app = `
const m = require(${JSON.stringify(path.join(__dirname, "..", "dist", "index.js"))});
m.init();
console.log("hello %s", "world", { a: 1 });
m.runWithLogContext({ requestId: "r1" }, () => console.warn("in context"));
process.stdout.write("raw write\\n");
console.error(new Error("boom"));
`;

const result = spawnSync(process.execPath, ["-e", app], {
  env: { ...process.env, LOG_FORMAT: "json", LOG_LEVEL: "info" },
  encoding: "utf8",
});
assert.equal(result.status, 0, result.stderr);

const lines = `${result.stdout}${result.stderr}`
  .split("\n")
  .filter((line) => line.startsWith("{"))
  .map((line) => JSON.parse(line));
const find = (msg) => lines.find((entry) => entry.msg === msg);

assert.deepEqual(find("hello world")?.args, [{ a: 1 }]);
assert.equal(find("hello world")?.tag, "console");
assert.deepEqual(find("in context")?.args, [{ requestId: "r1" }]);
assert.equal(find("in context")?.level, "warn");
assert.equal(find("raw write")?.tag, "stdout");
assert.equal(find("boom")?.level, "error");
assert.equal(lines.filter((entry) => entry.msg === "hello world").length, 1, "each call is logged once");

const runtime = typeof Bun !== "undefined" ? `Bun ${Bun.version}` : `Node.js ${process.version}`;
console.log(`runtime smoke test passed on ${runtime} (${lines.length} entries)`);
