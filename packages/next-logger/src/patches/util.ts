/**
 * Empty-message handling shared by the console patch and the browser entry.
 */

/**
 * True when a log call carries nothing worth printing: no arguments, or only
 * `undefined` / `null` / `""`. `0` and `false` are not empty.
 */
export function isEmptyMessage(args: readonly unknown[]): boolean {
  return args.every((arg) => arg === undefined || arg === null || arg === "");
}

/** Wraps a log function so that empty calls (see {@link isEmptyMessage}) are dropped. */
export function skipEmpty<TArgs extends unknown[]>(
  fn: (...args: TArgs) => void,
): (...args: TArgs) => void {
  return (...args: TArgs): void => {
    if (!isEmptyMessage(args)) fn(...args);
  };
}
