/**
 * The JSON reporter: one JSON object per line (NDJSON), for log aggregators.
 *
 * ```json
 * {"level":"info","type":"info","tag":"console","msg":"user signed in","date":"2026-07-12T10:00:00.000Z","args":[{"id":42}]}
 * ```
 *
 * - `level` — canonical level name (`error`, `warn`, `log`, `info`, `debug`, `trace`);
 * - `type` — consola's log type (`success`, `ready`, `fail`, …);
 * - `tag` — the logger tag (`console`, `next.js`, …), `""` when untagged;
 * - `msg` — every primitive argument and error message, in call order, with
 *   printf placeholders applied;
 * - `date` — ISO 8601 timestamp;
 * - `args` — the object, array and error arguments (omitted when none).
 *   Errors carry `name`, `message`, `stack`, `cause` and their own fields.
 *
 * Errors and warnings (levels 0–1) go to stderr, everything else to stdout.
 */

import type { LogObject } from "consola/core";
import type { Reporter } from "../core/reporter.js";
import { runInPipeline } from "../core/guard.js";
import { nodeStream } from "../core/runtime.js";
import { levelName } from "../core/levels.js";
import { toJsonSafe, toRecord } from "../core/record.js";

/** Where a JSON line is written. */
export interface JsonStream {
  write(chunk: string): unknown;
}

/** Builds the JSON object for one log call (exported for custom reporters). */
export function logObjectToJson(logObj: LogObject): Record<string, unknown> {
  const { message, data } = toRecord(logObj.message ? [logObj.message, ...(logObj.args ?? [])] : (logObj.args ?? []));
  const entry: Record<string, unknown> = {
    level: levelName(logObj.level),
    type: logObj.type,
    tag: logObj.tag ?? "",
    msg: message,
    date: logObj.date instanceof Date ? logObj.date.toISOString() : new Date().toISOString(),
  };
  if (data.length > 0) entry.args = data;
  return toJsonSafe(entry) as Record<string, unknown>;
}

/**
 * Creates the JSON reporter. Pass `stream` to write every line to one place
 * (tests, a file); by default levels 0–1 go to stderr and the rest to stdout.
 */
export function createJsonReporter(stream?: JsonStream): Reporter {
  return {
    log(logObj) {
      const line = `${JSON.stringify(logObjectToJson(logObj))}\n`;
      const target = stream ?? nodeStream(logObj.level <= 1 ? "stderr" : "stdout");
      if (target) runInPipeline(() => target.write(line));
      else (logObj.level <= 1 ? console.error : console.log)(line.trimEnd());
    },
  };
}
