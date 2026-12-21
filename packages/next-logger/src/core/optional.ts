/**
 * Lazily loading an optional peer dependency.
 */

/**
 * Memoises `loader` (a dynamic `import()` of an optional peer): the import
 * runs at most once, and a failure (peer not installed) resolves to `null`
 * instead of rejecting.
 */
export function lazyOptional<T>(loader: () => Promise<T>): () => Promise<T | null> {
  let cached: Promise<T | null> | undefined;
  return () => (cached ??= loader().catch(() => null));
}
