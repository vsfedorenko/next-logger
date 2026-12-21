/**
 * `@sentry/nextjs` is an optional peer that is not installed when this
 * package is built. A shorthand ambient module lets `import("@sentry/nextjs")`
 * type-check; the reporter narrows the result itself.
 */
declare module "@sentry/nextjs";
