/**
 * Loading an optional peer dependency synchronously, with an actionable
 * error when it is missing.
 */

/**
 * Runs `load` (a `require` of the peer). If it throws, rethrows an error that
 * names the backend and the install command, with the original as `cause`.
 */
export function requirePeerSync<T>(pkgName: string, backendName: string, load: () => T): T {
  try {
    return load();
  } catch (err) {
    throw new Error(
      `@vsfedorenko/next-logger: backend "${backendName}" requires the "${pkgName}" package. ` +
        `Install it: npm install ${pkgName}`,
      { cause: err },
    );
  }
}
