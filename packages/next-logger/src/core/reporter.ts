/**
 * The reporter type returned by this package's reporter factories.
 */

import type { ConsolaOptions, ConsolaReporter, LogObject } from "consola/core";

/**
 * A consola reporter whose `ctx` argument is optional — none of this
 * package's reporters read it, so they can also be driven by hand
 * (`reporter.log(logObj)`), e.g. from tests or a custom pipeline.
 */
export interface Reporter extends ConsolaReporter {
  log(logObj: LogObject, ctx?: { options: ConsolaOptions }): void;
}
