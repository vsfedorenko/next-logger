/**
 * The backend-agnostic {@link Logger} contract and helpers for building
 * loggers that wrap other loggers.
 */

/**
 * The minimal interface every logging backend implements.
 *
 * Structurally compatible with consola's `ConsolaInstance`, so a consola
 * instance is a `Logger` as-is; pino and winston are adapted by
 * `backends/pino` and `backends/winston`.
 */
export interface Logger {
  /** Numeric level in consola's convention (0 = error … 5 = trace). */
  readonly level: number;
  trace(...args: unknown[]): void;
  debug(...args: unknown[]): void;
  info(...args: unknown[]): void;
  warn(...args: unknown[]): void;
  error(...args: unknown[]): void;
  fatal(...args: unknown[]): void;
  log(...args: unknown[]): void;
  /** Returns a child logger tagged with `tag`. */
  withTag(tag: string): Logger;
}

/** The variadic log methods of {@link Logger}. */
export type LogMethodName = Exclude<keyof Logger, "level" | "withTag">;

/** Every {@link LogMethodName}, in declaration order. */
export const LOG_METHODS: readonly LogMethodName[] = [
  "trace",
  "debug",
  "info",
  "warn",
  "error",
  "fatal",
  "log",
];

/** Rewrites the arguments of one log call — see {@link mapLogger}. */
export type ArgsTransform = (
  method: LogMethodName,
  args: unknown[],
  forward: (args: unknown[]) => void,
) => void;

/**
 * Builds a {@link Logger} over `base` whose every log call goes through
 * `transform`, which may rewrite the arguments, drop the call, or forward it.
 * `level` stays live (read from `base`) and `withTag` children are wrapped
 * the same way via `rewrap`, so a transform survives tagging.
 */
export function mapLogger(
  base: Logger,
  transform: ArgsTransform,
  rewrap: (child: Logger) => Logger = (child) => mapLogger(child, transform),
): Logger {
  const wrapped = {
    get level(): number {
      return base.level;
    },
    withTag(tag: string): Logger {
      return rewrap(base.withTag(tag));
    },
  } as Logger;
  for (const method of LOG_METHODS) {
    (wrapped as unknown as Record<LogMethodName, (...args: unknown[]) => void>)[method] = (
      ...args: unknown[]
    ): void => {
      transform(method, args, (next) => base[method](...next));
    };
  }
  return wrapped;
}
