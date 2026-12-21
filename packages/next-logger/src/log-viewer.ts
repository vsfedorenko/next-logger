/**
 * The dev log viewer: a `/__logs` page showing the most recent log entries.
 *
 * ```ts
 * // instrumentation.ts
 * import { createLogViewerReporter } from "@vsfedorenko/next-logger/log-viewer";
 * (init() as ConsolaInstance).addReporter(createLogViewerReporter());
 * ```
 * ```ts
 * // app/__logs/route.ts
 * export { logViewerHandler as GET } from "@vsfedorenko/next-logger/log-viewer";
 * ```
 *
 * Query parameters: `format=json` returns the entries as JSON; `level=warn`
 * (a name or number) keeps that level and more severe; `tag=next.js` keeps
 * one tag. The handler answers 404 when `NODE_ENV` is `production`.
 */

import { clampLevel, parseLevel } from "./core/levels.js";
import { renderLogViewerHtml } from "./viewer/html.js";
import { getLogViewerEntries, getStore, type LogViewerEntry } from "./viewer/store.js";

export { createLogViewerReporter } from "./viewer/reporter.js";
export { getLogViewerEntries, resetLogViewer } from "./viewer/store.js";
export type { LogViewerEntry, LogViewerOptions } from "./viewer/store.js";

/** Route handler for the viewer page — export it as `GET` from a route file. */
export const logViewerHandler = async (request: Request): Promise<Response> => {
  if (process.env.NODE_ENV === "production") {
    return new Response("Not Found", { status: 404 });
  }
  const url = new URL(request.url);
  const entries = filterEntries(getLogViewerEntries(), url.searchParams);
  if (url.searchParams.get("format") === "json") {
    return Response.json({ count: entries.length, entries });
  }
  return new Response(renderLogViewerHtml(entries, getStore().capacity), {
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
  });
};

function filterEntries(
  entries: readonly LogViewerEntry[],
  params: URLSearchParams,
): readonly LogViewerEntry[] {
  const level = parseLevel(params.get("level") ?? undefined);
  const tag = params.get("tag");
  if (level === undefined && !tag) return entries;
  const max = level === undefined ? Infinity : clampLevel(level);
  return entries.filter((e) => e.level <= max && (!tag || e.tag === tag));
}
