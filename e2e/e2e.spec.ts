import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  fixtureDir,
  parseJsonLines,
  pinNextVersion,
  run,
  sleep,
  startFixtureServer,
  stripAnsi,
  type ServerHandle,
} from "./helpers";

/**
 * Real end-to-end test.
 *
 * Spins up an actual Next.js 16 (Turbopack) application (the static fixture in
 * ./fixture), installs the built @vsfedorenko/next-logger into it (via
 * file:../..), builds the app, starts the production server, and asserts on the
 * server's JSON log output that:
 *   - console.log / console.warn / console.debug are routed through consola
 *     (tag 'console') — warn & error go to stderr, captured here too,
 *   - the `logger.consola.level` from next.config is applied (a debug-level
 *     message only emits when level >= 4),
 *   - Next's own startup logging is routed through the patch (tag 'next.js') —
 *     this uses the SAME module instance Next uses, unlike a manual route import
 *     (which Turbopack isolates into a separate bundle instance).
 *
 * Heavy: performs next build. Run via `bun run test:e2e` (fixtures resolve
 * the library through bun workspaces — see the root package.json).
 */

const FIXTURE = fixtureDir("fixture");
const PORT = 3917;
const BASE = `http://localhost:${PORT}`;

type JsonLog = { msg?: string; tag?: string; level?: string; type?: string; args?: unknown[] };

const REQUEST_ID = "e2e-req-1";

describe("real Next.js app", () => {
  let handle: ServerHandle | undefined;
  // Live view of everything the server writes (stdout + stderr).
  const output = (): string => handle?.read() ?? "";

  beforeAll(async () => {
    // 0. Matrix override: pin a different Next version when asked
    //    (NEXT_VERSION=15 / 16.1.0 / …) — default keeps the committed range.
    await pinNextVersion(FIXTURE);
    // 1. Install fixture deps (next, react, consola, + this package via
    //    the bun workspace — node_modules is isolated per fixture).
    await run(FIXTURE, "bun", ["install"], 240_000);
    // 2. Build the Next.js app (Turbopack is the Next 16 default).
    await run(FIXTURE, "bun", ["run", "build"], 240_000);

    // 3. Start the production server with JSON output, capturing both streams.
    handle = await startFixtureServer({
      cwd: FIXTURE,
      port: PORT,
      env: { LOG_FORMAT: "json" },
    });
  }, 300_000);

/**
 * Text mode in a non-TTY (the default in containers and CI): 0.9.x printed
 * every console call twice there — once formatted, once re-captured from
 * stdout as "[stdout] …" — and split pretty-printed objects into one entry
 * per line.
 */
describe("real Next.js app — text output", () => {
  const TEXT_PORT = 3918;
  let handle: ServerHandle | undefined;

  beforeAll(async () => {
    // The fixture is already installed and built by the JSON suite above
    // (same file, sequential), but build again if this suite runs alone.
    await run(FIXTURE, "bun", ["install"], 240_000);
    await run(FIXTURE, "bun", ["run", "build"], 240_000);
    handle = await startFixtureServer({ cwd: FIXTURE, port: TEXT_PORT });
  }, 300_000);

  afterAll(() => {
    handle?.server.kill("SIGTERM");
  });

  it("prints each console call once, objects kept whole", async () => {
    const before = handle!.read().length;
    const res = await fetch(`http://localhost:${TEXT_PORT}/api/log`);
    expect(res.ok).toBe(true);
    await sleep(1000);
    const text = stripAnsi(handle!.read().slice(before));
    expect(text.match(/E2E_CONSOLE_TEST/g)).toHaveLength(1);
    expect(text.match(/E2E_OBJECT/g)).toHaveLength(1);
    expect(text.match(/items/g)).toHaveLength(1);
    expect(text).not.toMatch(/\[stdout\].*E2E_/);
    expect(text).toMatch(/\[console\].*E2E_CONSOLE_TEST/);
  }, 30_000);
}, 300_000);

  afterAll(() => {
    handle?.server.kill("SIGTERM");
  });

  // Hit /api/log and return only the JSON logs emitted SINCE the call.
  async function logsSinceHit(): Promise<JsonLog[]> {
    const before = output().length;
    const res = await fetch(`${BASE}/api/log`, { headers: { "X-Request-ID": REQUEST_ID } });
    expect(res.ok).toBe(true);
    await sleep(1000); // let the patched logger flush
    return parseJsonLines<JsonLog>(output().slice(before), ["msg", "level"]);
  }

  it("attaches the request's correlation ID to everything logged while handling it", async () => {
    const logs = await logsSinceHit();
    const plain = logs.find((e) => e.msg === "E2E_CONSOLE_TEST");
    expect(plain?.args).toEqual([{ requestId: REQUEST_ID }]);
    // An object argument gets the ID merged in, not a second object.
    const object = logs.find((e) => e.msg === "E2E_OBJECT");
    expect(object?.args).toEqual([{ requestId: REQUEST_ID, order: { id: 42, items: ["a", "b"] } }]);
  }, 30_000);

  it("emits every console call exactly once (no re-capture of its own output)", async () => {
    const logs = await logsSinceHit();
    expect(logs.filter((e) => e.msg === "E2E_CONSOLE_TEST")).toHaveLength(1);
    expect(logs.filter((e) => e.msg?.includes("E2E_CONSOLE_TEST") && e.tag !== "console")).toHaveLength(0);
  }, 30_000);

  it("routes console.log through consola tagged 'console' (stdout)", async () => {
    const logs = await logsSinceHit();
    const entry = logs.find((e) => e.msg === "E2E_CONSOLE_TEST");
    expect(entry, "expected E2E_CONSOLE_TEST in JSON output").toBeTruthy();
    expect(entry?.tag).toBe("console");
  }, 30_000);

  it("routes console.warn through consola tagged 'console' (stderr)", async () => {
    const logs = await logsSinceHit();
    const entry = logs.find((e) => e.msg === "E2E_CONSOLE_WARN");
    expect(entry, "warn goes to stderr — expected E2E_CONSOLE_WARN").toBeTruthy();
    expect(entry?.tag).toBe("console");
  }, 30_000);

  it("applies logger.consola.level from next.config (debug visible → level ≥ 4)", async () => {
    const logs = await logsSinceHit();
    const entry = logs.find((e) => e.msg === "E2E_DEBUG_TEST");
    expect(entry, "debug hidden — configured level (4) not applied").toBeTruthy();
  }, 30_000);

  it("tags Next.js-style marker lines as 'next.js' (classifier, end to end)", async () => {
    // The real `next start` startup banner prints before register() runs, so
    // it can't be asserted deterministically. Instead the route emits a
    // marker-prefixed line and we verify the console-sink classifier tags it
    // 'next.js' — the same code path Next's own logs take.
    const logs = await logsSinceHit();
    const entry = logs.find((e) => e.msg?.includes("E2E_NEXT_STYLE"));
    expect(entry, "expected E2E_NEXT_STYLE in JSON output").toBeTruthy();
    expect(entry?.tag).toBe("next.js");
  }, 30_000);
}, 300_000);

/**
 * Text mode in a non-TTY (the default in containers and CI): 0.9.x printed
 * every console call twice there — once formatted, once re-captured from
 * stdout as "[stdout] …" — and split pretty-printed objects into one entry
 * per line.
 */
describe("real Next.js app — text output", () => {
  const TEXT_PORT = 3918;
  let handle: ServerHandle | undefined;

  beforeAll(async () => {
    // The fixture is already installed and built by the JSON suite above
    // (same file, sequential), but build again if this suite runs alone.
    await run(FIXTURE, "bun", ["install"], 240_000);
    await run(FIXTURE, "bun", ["run", "build"], 240_000);
    handle = await startFixtureServer({ cwd: FIXTURE, port: TEXT_PORT });
  }, 300_000);

  afterAll(() => {
    handle?.server.kill("SIGTERM");
  });

  it("prints each console call once, objects kept whole", async () => {
    const before = handle!.read().length;
    const res = await fetch(`http://localhost:${TEXT_PORT}/api/log`);
    expect(res.ok).toBe(true);
    await sleep(1000);
    const text = stripAnsi(handle!.read().slice(before));
    expect(text.match(/E2E_CONSOLE_TEST/g)).toHaveLength(1);
    expect(text.match(/E2E_OBJECT/g)).toHaveLength(1);
    expect(text.match(/items/g)).toHaveLength(1);
    expect(text).not.toMatch(/\[stdout\].*E2E_/);
    expect(text).toMatch(/\[console\].*E2E_CONSOLE_TEST/);
  }, 30_000);
}, 300_000);
