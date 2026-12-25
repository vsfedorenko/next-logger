/**
 * The Sentry reporter: records every log entry as a Sentry breadcrumb, so an
 * error event arrives with the log lines that led up to it.
 *
 * ```ts
 * import { createSentryBreadcrumbReporter } from "@vsfedorenko/next-logger/reporters/sentry";
 * (getLogger() as ConsolaInstance).addReporter(createSentryBreadcrumbReporter());
 * ```
 *
 * `@sentry/nextjs` is imported lazily on first use; when it is not installed
 * the reporter does nothing.
 */

import type { LogObject } from "consola/core";
import type { Reporter } from "../core/reporter.js";
import { clampLevel } from "../core/levels.js";
import { lazyOptional } from "../core/optional.js";
import { splitLogArgs } from "../core/record.js";

/** Sentry breadcrumb level. */
export type SeverityLevel = "fatal" | "error" | "warning" | "log" | "info" | "debug";

/** Consola level (index) → Sentry severity. */
const SEVERITY: readonly SeverityLevel[] = ["error", "warning", "log", "info", "debug", "debug"];

/** A Sentry breadcrumb. */
export interface SentryBreadcrumb {
  level?: SeverityLevel;
  category?: string;
  message?: string;
  data?: Record<string, unknown>;
  timestamp?: number;
}

/**
 * Converts a log object to a breadcrumb: the tag is the category (`console`
 * when untagged), primitives form the message, objects and errors (without
 * stacks, to keep breadcrumbs small) go to `data`.
 */
export function logObjectToBreadcrumb(logObj: LogObject): SentryBreadcrumb {
  const { messageParts, structured } = splitLogArgs(logObj, {
    serializeError: (error) => ({ name: error.name, message: error.message }),
  });
  const crumb: SentryBreadcrumb = {
    level: logObj.type === "fatal" ? "fatal" : (SEVERITY[clampLevel(logObj.level)] ?? "info"),
    category: logObj.tag || "console",
    message: messageParts.length > 0 ? messageParts.join(" ") : undefined,
    data: Object.keys(structured).length > 0 ? structured : undefined,
  };
  if (logObj.date instanceof Date) crumb.timestamp = logObj.date.getTime() / 1000;
  return crumb;
}

const importSentry = lazyOptional(
  () => import("@sentry/nextjs") as Promise<{ addBreadcrumb(crumb: SentryBreadcrumb): void }>,
);

/** Creates the Sentry breadcrumb reporter. */
export function createSentryBreadcrumbReporter(): Reporter {
  return {
    log(logObj) {
      const crumb = logObjectToBreadcrumb(logObj);
      void importSentry().then((sentry) => sentry?.addBreadcrumb(crumb));
    },
  };
}
