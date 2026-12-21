/**
 * The OpenTelemetry reporter: exports logs over OTLP/HTTP with JSON encoding
 * (`POST <endpoint>/v1/logs`), in batches, with `fetch` and no dependencies.
 *
 * ```ts
 * import { createOtlpLogsReporter } from "@vsfedorenko/next-logger/reporters/otlp";
 * (getLogger() as ConsolaInstance).addReporter(createOtlpLogsReporter({ serviceName: "web" }));
 * ```
 *
 * Configuration follows the OpenTelemetry environment variables:
 * `OTEL_EXPORTER_OTLP_LOGS_ENDPOINT`, else `OTEL_EXPORTER_OTLP_ENDPOINT` +
 * `/v1/logs`; `OTEL_SERVICE_NAME`; `OTEL_EXPORTER_OTLP_LOGS_HEADERS` /
 * `OTEL_EXPORTER_OTLP_HEADERS` (`key=value,key2=value2`). Without an endpoint
 * the reporter is a no-op and says so once on stderr.
 *
 * Records follow the OTLP log data model: `body` and attribute values are
 * `AnyValue`s, attributes are `KeyValue` lists, severities use the spec's
 * numbers (TRACE 1 … FATAL 21).
 */

import type { LogObject } from "consola/core";
import { clampLevel } from "../core/levels.js";
import { internalWarn } from "../core/internal.js";
import { splitLogArgs, toJsonSafe } from "../core/record.js";
import { createBatchingReporter, type BatchingOptions, type FlushableReporter } from "./batching.js";

/** OTLP severity number (1–24). */
export type SeverityNumber = number;

/** Options for {@link createOtlpLogsReporter}. */
export interface OtlpLogsReporterOptions extends BatchingOptions {
  /** Full logs endpoint; overrides the `OTEL_*` variables. */
  endpoint?: string;
  /** `service.name` resource attribute (default `OTEL_SERVICE_NAME`). */
  serviceName?: string;
  /** Extra resource attributes. */
  resourceAttributes?: Record<string, string>;
  /** Instrumentation scope name (default `@vsfedorenko/next-logger`). */
  scopeName?: string;
  /** Extra request headers (merged over the `OTEL_*_HEADERS` variables). */
  headers?: Record<string, string>;
}

/** An OTLP reporter; `flush()` sends what is buffered. */
export type OtlpReporter = FlushableReporter;

/** An OTLP `AnyValue`. */
export type OtlpAnyValue =
  | { stringValue: string }
  | { boolValue: boolean }
  | { intValue: string }
  | { doubleValue: number }
  | { arrayValue: { values: OtlpAnyValue[] } }
  | { kvlistValue: { values: OtlpKeyValue[] } };

/** An OTLP `KeyValue`. */
export interface OtlpKeyValue {
  key: string;
  value: OtlpAnyValue;
}

/** One OTLP `LogRecord`. */
export interface OtlpLogRecord {
  timeUnixNano: string;
  observedTimeUnixNano: string;
  severityNumber: SeverityNumber;
  severityText: string;
  body: OtlpAnyValue;
  attributes?: OtlpKeyValue[];
}

/** The OTLP `ExportLogsServiceRequest` body. */
export interface OtlpLogsExportRequest {
  resourceLogs: Array<{
    resource: { attributes: OtlpKeyValue[] };
    scopeLogs: Array<{ scope: { name: string }; logRecords: OtlpLogRecord[] }>;
  }>;
}

const SCOPE_NAME = "@vsfedorenko/next-logger";

/** Consola level (index) → [severity number, severity text]. */
const SEVERITY: readonly (readonly [number, string])[] = [
  [17, "ERROR"],
  [13, "WARN"],
  [9, "INFO"],
  [9, "INFO"],
  [5, "DEBUG"],
  [1, "TRACE"],
];

/**
 * Maps a consola level to an OTLP severity number: error 17, warn 13,
 * log/info 9, debug 5, trace 1. (`fatal` log types map to 21 in
 * {@link logObjectToOtlpRecord}.)
 */
export function consolaLevelToSeverityNumber(level: number): SeverityNumber {
  return SEVERITY[clampLevel(level)]![0];
}

/** Encodes a JS value as an OTLP `AnyValue`. */
export function toAnyValue(value: unknown): OtlpAnyValue {
  const safe = toJsonSafe(value);
  return encode(safe);
}

function encode(value: unknown): OtlpAnyValue {
  if (value === null || value === undefined) return { stringValue: "" };
  switch (typeof value) {
    case "string":
      return { stringValue: value };
    case "boolean":
      return { boolValue: value };
    case "number":
      return Number.isInteger(value) ? { intValue: String(value) } : { doubleValue: value };
  }
  if (Array.isArray(value)) return { arrayValue: { values: value.map(encode) } };
  if (typeof value === "object") {
    return {
      kvlistValue: {
        values: Object.entries(value as Record<string, unknown>).map(([key, v]) => ({
          key,
          value: encode(v),
        })),
      },
    };
  }
  return { stringValue: String(value) };
}

function toKeyValues(record: Record<string, unknown>): OtlpKeyValue[] {
  return Object.entries(record).map(([key, value]) => ({ key, value: toAnyValue(value) }));
}

/**
 * Converts a log object to an OTLP `LogRecord`. The message forms the body;
 * object arguments become `arg_N` attributes and errors `arg_N.exception`
 * (`{ type, message, stacktrace }`); the tag becomes `log.tag`.
 */
export function logObjectToOtlpRecord(logObj: LogObject): OtlpLogRecord {
  const [severityNumber, severityText] =
    logObj.type === "fatal" ? [21, "FATAL"] : SEVERITY[clampLevel(logObj.level)]!;
  const { messageParts, structured } = splitLogArgs(logObj, {
    errorKey: (i) => `arg_${i}.exception`,
    serializeError: (error) => ({ type: error.name, message: error.message, stacktrace: error.stack }),
  });
  const attributes: Record<string, unknown> = { ...structured };
  if (logObj.tag) attributes["log.tag"] = logObj.tag;
  const time = unixNano(logObj.date instanceof Date ? logObj.date : new Date());
  const record: OtlpLogRecord = {
    timeUnixNano: time,
    observedTimeUnixNano: time,
    severityNumber,
    severityText,
    body: { stringValue: messageParts.join(" ") || "(empty)" },
  };
  if (Object.keys(attributes).length > 0) record.attributes = toKeyValues(attributes);
  return record;
}

function unixNano(date: Date): string {
  return (BigInt(Math.trunc(date.getTime())) * 1_000_000n).toString();
}

/**
 * Resolves the logs endpoint from `OTEL_EXPORTER_OTLP_LOGS_ENDPOINT`, else
 * `OTEL_EXPORTER_OTLP_ENDPOINT` + `/v1/logs`.
 */
export function resolveOtlpEndpoint(): string | undefined {
  const signal = process.env.OTEL_EXPORTER_OTLP_LOGS_ENDPOINT;
  if (signal) return signal;
  const base = process.env.OTEL_EXPORTER_OTLP_ENDPOINT;
  return base ? `${base.replace(/\/+$/, "")}/v1/logs` : undefined;
}

/** Parses an `OTEL_*_HEADERS` value (`k=v,k2=v2`, values URL-encoded). */
export function parseOtlpHeaders(raw: string | undefined): Record<string, string> {
  const headers: Record<string, string> = {};
  if (!raw) return headers;
  for (const pair of raw.split(",")) {
    const eq = pair.indexOf("=");
    if (eq <= 0) continue;
    const key = pair.slice(0, eq).trim();
    const value = pair.slice(eq + 1).trim();
    try {
      headers[key] = decodeURIComponent(value);
    } catch {
      headers[key] = value;
    }
  }
  return headers;
}

/** Creates the OTLP reporter. `transport` replaces `fetch` (tests). */
export function createOtlpLogsReporter(
  options: OtlpLogsReporterOptions = {},
  transport: typeof fetch = fetch,
): OtlpReporter {
  const endpoint = options.endpoint ?? resolveOtlpEndpoint();
  if (!endpoint) {
    internalWarn(
      "otlp reporter is a no-op — set OTEL_EXPORTER_OTLP_LOGS_ENDPOINT (or OTEL_EXPORTER_OTLP_ENDPOINT) to enable it",
    );
    return { log() {}, flush: () => Promise.resolve() };
  }
  const serviceName = options.serviceName ?? process.env.OTEL_SERVICE_NAME;
  const resource: Record<string, string> = {};
  if (serviceName) resource["service.name"] = serviceName;
  Object.assign(resource, options.resourceAttributes);
  const resourceAttributes = toKeyValues(resource);
  const scope = { name: options.scopeName ?? SCOPE_NAME };
  const headers = {
    ...parseOtlpHeaders(process.env.OTEL_EXPORTER_OTLP_HEADERS),
    ...parseOtlpHeaders(process.env.OTEL_EXPORTER_OTLP_LOGS_HEADERS),
    ...options.headers,
    "Content-Type": "application/json",
  };

  return createBatchingReporter<OtlpLogRecord>({
    url: endpoint,
    headers,
    toEntry: logObjectToOtlpRecord,
    buildBody: (logRecords) => {
      const request: OtlpLogsExportRequest = {
        resourceLogs: [{ resource: { attributes: resourceAttributes }, scopeLogs: [{ scope, logRecords }] }],
      };
      return JSON.stringify(request);
    },
    label: "otlp",
    entryNoun: "records",
    batchSize: options.batchSize,
    flushIntervalMs: options.flushIntervalMs,
    transport,
  });
}
