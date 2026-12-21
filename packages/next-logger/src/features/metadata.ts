/**
 * Structured metadata: a fixed bag of fields attached to every entry a
 * logger produces.
 *
 * ```ts
 * const log = withMetadata(getLogger(), { service: "api", region: "eu" });
 * log.info("boot");                 // → info("boot", { service, region })
 * log.info("user", { id: 7 });      // → info("user", { service, region, id: 7 })
 * ```
 */

import type { Logger } from "../core/logger.js";
import { mapLogger } from "../core/logger.js";
import { isPlainObject } from "../core/record.js";

/**
 * Attaches `fields` to a log call's arguments: they are merged UNDER every
 * plain-object argument (the call's own keys win), or appended as a new
 * trailing object when the call has none. Returns `args` itself when
 * `fields` is empty.
 */
export function attachFields(args: readonly unknown[], fields: Record<string, unknown>): unknown[] {
  if (Object.keys(fields).length === 0) return args as unknown[];
  let merged = false;
  const out = args.map((arg) => {
    if (!isPlainObject(arg)) return arg;
    merged = true;
    return { ...fields, ...arg };
  });
  if (!merged) out.push({ ...fields });
  return out;
}

/**
 * Returns a logger that attaches `metadata` to every entry (see
 * {@link attachFields}). Children created with `withTag` keep it. The
 * metadata object is copied, so later changes to it have no effect.
 */
export function withMetadata(logger: Logger, metadata: Record<string, unknown>): Logger {
  const fields = { ...metadata };
  return mapLogger(
    logger,
    (_method, args, forward) => forward(attachFields(args, fields)),
    (child) => withMetadata(child, fields),
  );
}

/** The env var read by {@link resolveMetadataFromEnv}. */
export const METADATA_ENV_VAR = "LOG_METADATA";

/**
 * Reads deployment-wide metadata from `LOG_METADATA` (a JSON object, e.g.
 * `{"service":"api","version":"1.4.0"}`). `init()` attaches it to everything
 * routed from `console.*` and the output streams. Missing, empty, malformed
 * or non-object values yield `{}` — never a boot failure.
 */
export function resolveMetadataFromEnv(): Record<string, unknown> {
  const raw = process.env.LOG_METADATA;
  if (raw == null || raw.trim() === "") return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    return isPlainObject(parsed) ? parsed : {};
  } catch {
    return {};
  }
}
