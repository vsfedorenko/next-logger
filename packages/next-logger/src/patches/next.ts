/**
 * Recognising Next.js' own output.
 *
 * Next.js prints through `console.*` (and occasionally straight to stdout)
 * with recognisable shapes. This module classifies a line so the console
 * patch and the stream capture can tag it `next.js` and pick a level. It
 * never imports Next.js, so it keeps working under Turbopack and across
 * Next.js versions; an unrecognised line is simply untagged, never dropped.
 */

/** Matches ANSI escape sequences: CSI (colours, cursor moves, erase) and OSC (titles, links). */
export const ANSI_REGEX = /\u001b(?:\[[0-9;?]*[ -/]*[@-~]|\][^\u0007\u001b]*(?:\u0007|\u001b\\))/g;

/** Strips ANSI escape sequences. */
export function stripAnsi(text: string): string {
  return text.replace(ANSI_REGEX, "");
}

/** Line markers Next.js uses for informational output (`▲ Next.js 16`, `✓ Ready`, `● Compiling`). */
export const INFO_MARKERS: readonly string[] = ["▲", "✓", "●", "○"];
/** Warning marker (`⚠ …`). */
export const WARN_MARKERS: readonly string[] = ["⚠"];
/** Error markers (`⨯ …`, U+2A2F, and `✗`, U+2717). */
export const ERROR_MARKERS: readonly string[] = ["⨯", "✗"];

/** The tag given to Next.js' own output. */
export const NEXT_TAG = "next.js";

const INFO_PREFIX = "ℹ";
const VERBS = "GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS";

/** The dev-server request log, `GET /path 200 in 12ms`; groups: verb, path, status. */
export const HTTP_REQUEST_LOG_CAPTURE = new RegExp(`^(${VERBS})\\s+(\\S+)\\s+(\\d{3})\\s+in\\s+`);
/**
 * Bracketed prefixes that Next.js and its common plugins print: `[browser]`,
 * `[Fast Refresh]`, `[HMR]`, `[MDX]`, the browser-console bridge
 * `[console 6:12 PM]`, … Only these count: a bracket alone is not enough,
 * because apps prefix their own logs the same way (`[auth] signed in`).
 */
const NEXT_BRACKETS = /^\[(?:browser|Fast Refresh|(?:Server )?HMR|next|MDX|Test Mode|console [^\]]*)\]/;

/** Removes a leading `ℹ` (consola's info glyph) that some Next.js versions add. */
export function stripInfoPrefix(line: string): string {
  return line.startsWith(INFO_PREFIX) ? line.slice(INFO_PREFIX.length).trimStart() : line;
}

/** What {@link classifyNextLine} learned about a line. */
export interface NextLineInfo {
  /** The line is Next.js output. */
  next: boolean;
  /** The level the line implies, if any. */
  level?: "info" | "warn" | "error";
}

/**
 * Classifies one line of output (ANSI allowed). A line is Next.js output when
 * it starts with a Next.js marker (optionally behind `ℹ`), is a request log
 * line (level from the HTTP status), or opens with a known bracketed component
 * prefix (`[MDX] …`, `[browser] …`, `[Fast Refresh] …`).
 */
export function classifyNextLine(line: string): NextLineInfo {
  const head = stripInfoPrefix(stripAnsi(line).trimStart());
  if (INFO_MARKERS.some((m) => head.startsWith(m))) return { next: true, level: "info" };
  if (WARN_MARKERS.some((m) => head.startsWith(m))) return { next: true, level: "warn" };
  if (ERROR_MARKERS.some((m) => head.startsWith(m))) return { next: true, level: "error" };
  const request = HTTP_REQUEST_LOG_CAPTURE.exec(head);
  if (request) {
    const status = Number(request[3]);
    return { next: true, level: status >= 500 ? "error" : status >= 400 ? "warn" : "info" };
  }
  return { next: NEXT_BRACKETS.test(head) };
}

/**
 * True when a `console.*` call looks like Next.js output — judged by its first
 * string argument (see {@link classifyNextLine}).
 */
export function isNextLog(args: readonly unknown[]): boolean {
  const first = args.find((a): a is string => typeof a === "string");
  return first !== undefined && classifyNextLine(first).next;
}
