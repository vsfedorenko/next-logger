/**
 * The reporter that feeds the dev log viewer.
 */

import type { Reporter } from "../core/reporter.js";
import { clampLevel } from "../core/levels.js";
import { splitLogArgs } from "../core/record.js";
import { pushEntry, type LogViewerOptions } from "./store.js";

const LEVEL_NAMES = ["ERROR", "WARN", "LOG", "INFO", "DEBUG", "TRACE"] as const;

/** Creates the reporter that records entries for `/__logs`. */
export function createLogViewerReporter(options: LogViewerOptions = {}): Reporter {
  return {
    log(logObj) {
      const { messageParts, structured } = splitLogArgs(logObj);
      const level = clampLevel(logObj.level);
      pushEntry(
        {
          time: (logObj.date instanceof Date ? logObj.date : new Date()).getTime(),
          level,
          levelName: LEVEL_NAMES[level] ?? "INFO",
          tag: logObj.tag ?? "",
          message: messageParts.join(" ") || "(empty)",
          extras: structured,
        },
        options,
      );
    },
  };
}
