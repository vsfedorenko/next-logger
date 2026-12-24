/**
 * Runtime detection.
 *
 * Next.js runs middleware (on Next 15, and `middleware.ts` on 16) and routes
 * with `export const runtime = "edge"` in its Edge Runtime: a sandbox with
 * `console`, `fetch` and `AsyncLocalStorage` but no `process.stdout`, no
 * `process.on` and no instrumentation hook — so `init()` never runs there.
 * Code that touches Node-only APIs at import time must check first: Next.js
 * fails the build when such an access throws during module evaluation.
 */

/** `true` inside the Next.js / Vercel Edge Runtime. */
export function isEdgeRuntime(): boolean {
  return typeof (globalThis as { EdgeRuntime?: unknown }).EdgeRuntime === "string";
}

/**
 * `process.stdout` / `process.stderr`, or `undefined` in the Edge Runtime and
 * wherever `process` has no such stream. Node-only stream access goes
 * through here, so edge bundles of this package carry no direct
 * `process.stdout` reference (Next.js warns about each one).
 */
export function nodeStream(name: "stdout" | "stderr"): NodeJS.WriteStream | undefined {
  if (isEdgeRuntime()) return undefined;
  const proc = (globalThis as { process?: Partial<NodeJS.Process> }).process;
  return proc?.[name];
}
