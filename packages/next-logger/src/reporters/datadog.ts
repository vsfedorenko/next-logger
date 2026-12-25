/**
 * The Datadog reporter: sends logs straight to the Datadog Logs HTTP intake
 * (`/api/v2/logs`) in batches, with `fetch` and no dependencies.
 *
 * ```ts
 * import { createDatadogLogsReporter } from "@vsfedorenko/next-logger/reporters/datadog";
 * (getLogger() as ConsolaInstance).addReporter(
 *   createDatadogLogsReporter({ service: "web", env: "prod" }),
 * );
 * ```
 *
 * The API key comes from `DATADOG_API_KEY` (or `DD_API_KEY`) — never from
 * config, which is inlined into the build. Without a key the reporter is a
 * no-op and says so once on stderr.
 */

import type { LogObject } from "consola/core";
import { clampLevel } from "../core/levels.js";
import { internalWarn } from "../core/internal.js";
import { splitLogArgs } from "../core/record.js";
import { toJsonSafe } from "../core/record.js";
import { createBatchingReporter, type BatchingOptions, type FlushableReporter } from "./batching.js";

/** Datadog log status. */
export type DatadogStatus = "error" | "warning" | "info" | "debug";

/** Consola level (index) → Datadog status. */
const STATUS: readonly DatadogStatus[] = ["error", "warning", "info", "info", "debug", "debug"];

/** Options for {@link createDatadogLogsReporter}. */
export interface DatadogLogsReporterOptions extends BatchingOptions {
  /** Datadog site, e.g. `datadoghq.eu` (default `datadoghq.com`). */
  site?: string;
  /** The `service` attribute. */
  service?: string;
  /** Adds an `env:<env>` tag. */
  env?: string;
  /** Extra tags, comma-separated (`team:core,region:eu`). */
  ddtags?: string;
  /** Full intake URL; overrides `site`. */
  intakeUrl?: string;
}

/** A Datadog reporter; `flush()` sends what is buffered. */
export type DatadogReporter = FlushableReporter;

/** One entry of the Datadog intake payload. */
export interface DatadogLogEntry {
  message: string;
  status: DatadogStatus;
  date?: string;
  service?: string;
  ddsource?: string;
  ddtags?: string;
  logger?: { name: string };
  [key: string]: unknown;
}

const DEFAULT_SITE = "datadoghq.com";
const SOURCE = "next-logger";

/**
 * Converts a log object to a Datadog entry. Object and error arguments are
 * attached as `arg_0`, `arg_1`, … (by position); the tag becomes
 * `logger.name`.
 */
export function logObjectToDatadogEntry(
  logObj: LogObject,
  options: Pick<DatadogLogsReporterOptions, "service" | "env" | "ddtags"> = {},
): DatadogLogEntry {
  const { messageParts, structured } = splitLogArgs(logObj);
  const tags = [options.env ? `env:${options.env}` : "", options.ddtags ?? ""]
    .filter(Boolean)
    .join(",");
  const entry: DatadogLogEntry = {
    message: messageParts.join(" ") || "(empty)",
    status: STATUS[clampLevel(logObj.level)] ?? "info",
    ddsource: SOURCE,
  };
  if (logObj.date instanceof Date) entry.date = logObj.date.toISOString();
  if (options.service) entry.service = options.service;
  if (tags) entry.ddtags = tags;
  if (logObj.tag) entry.logger = { name: logObj.tag };
  Object.assign(entry, structured);
  return entry;
}

/**
 * Creates the Datadog reporter. `transport` replaces `fetch` (tests).
 */
export function createDatadogLogsReporter(
  options: DatadogLogsReporterOptions = {},
  transport: typeof fetch = fetch,
): DatadogReporter {
  const apiKey = process.env.DATADOG_API_KEY || process.env.DD_API_KEY;
  if (!apiKey) {
    internalWarn(
      "datadog reporter is a no-op — set DATADOG_API_KEY (or DD_API_KEY) to enable it",
    );
    return { log() {}, flush: () => Promise.resolve() };
  }
  const url = options.intakeUrl ?? `https://http-intake.logs.${options.site ?? DEFAULT_SITE}/api/v2/logs`;
  return createBatchingReporter<DatadogLogEntry>({
    url,
    headers: { "Content-Type": "application/json", "DD-API-KEY": apiKey },
    toEntry: (logObj) => logObjectToDatadogEntry(logObj, options),
    buildBody: (batch) => JSON.stringify(toJsonSafe(batch)),
    label: "datadog",
    entryNoun: "entries",
    batchSize: options.batchSize,
    flushIntervalMs: options.flushIntervalMs,
    transport,
  });
}
