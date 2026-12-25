# Upgrading from 0.9 to 1.x

1.0 is a rewrite of the internals. The public API — every export and every
subpath in the `exports` map — is unchanged, so most apps upgrade without
code changes. What changes is **output**: several 0.9 behaviours were bugs,
and fixing them changes what lands in your logs. Check the items marked
**output** against your dashboards, alerts and parsers.

## Fixed bugs that change output

- **Text mode no longer prints everything twice (output).** In a non-TTY
  (Docker, CI, most hosting) 0.9 printed each `console.*` call once
  formatted and once re-captured as `[stdout] …`, and split pretty-printed
  objects into one entry per line. 1.0 prints each call once. Nothing to do,
  unless you had filtered the duplicates out downstream.
- **Raw multi-line writes stay together (output).** A stack trace written
  straight to stderr is now one entry instead of one entry per line.
- **App lines that start with a bracket stay `console` (output).** 0.9
  tagged any line opening with `[…]` as `next.js`, so `[auth] signed in`
  from your own code looked like framework output. Since 1.1 only the
  prefixes Next.js and common plugins print count (`[browser]`,
  `[Fast Refresh]`, `[HMR]`, `[MDX]`, `[console 6:12 PM]` …). If you hide
  `tag=next.js` downstream, your own bracketed logs now show up.
- **JSON `msg` keeps every primitive (output).** 0.9 stopped at the first
  object argument and dropped strings after it (`console.error("a", err, "b")`
  lost `"b"`) and moved numbers into `args`. 1.0 joins every string, number,
  boolean and error message, in order, and applies printf placeholders
  (`"%s took %dms"`). `args` holds only objects, arrays and errors. The `type`
  field, documented before but never written, is now present.
- **pino backend keeps structure (output).** 0.9 flattened every argument
  into one `msg` string (objects as JSON text, errors without their stack).
  1.0 merges plain-object arguments into the pino record, passes the first
  error as `err` and keeps other values under `args`.
- **OTLP records follow the spec (output).** 0.9 sent `body` and
  `attributes` as plain JSON, which OTLP/JSON does not accept, and mapped
  severities backwards (errors as 9/INFO, traces as 19/ERROR). 1.0 sends
  `AnyValue` / `KeyValue` encodings and the spec's severity numbers (error 17,
  warn 13, info 9, debug 5, trace 1, fatal 21). The error attribute's stack
  key is now `stacktrace`.
- **Datadog entries carry their timestamp (output).** `date` and
  `logger.name` (the tag) are added, so batching no longer shifts times.
- **Redaction covers error stacks.** A secret in an error's message was
  scrubbed from `message` but still visible in `stack`.
- **A non-2xx answer from Datadog / the OTLP collector is reported** (a wrong
  API key used to look like success).
- **`backend: "consola"` behaves like the default.** It now honours
  `LOG_LEVEL`, `LOG_FORMAT=json` and the `reporters` list, which 0.9 ignored
  on that path.
- **winston `backendOptions.logger` with an unknown name fails at `init()`.**
  0.9 silently created an empty logger with no transports.

## New behaviour you may want to know about

- **Request context and `LOG_METADATA` are attached automatically** to
  everything routed from `console.*` and the output streams. 0.9 documented
  `LOG_METADATA` as "applied at boot" but never applied it, and correlation
  IDs never reached `console.*` output. If you were adding them by hand
  around `console.*`, remove that to avoid duplicates. `getLogger()` still
  returns the plain backend logger.
- **Sampling never drops `error` / `fatal`.** Pass `{ always: [] }` to
  `sampleLogger` to sample them as before.
- **Unsafe `X-Request-ID` headers are replaced** by a fresh UUID (longer than
  128 characters, spaces, quotes or control characters).
- **`withLogger()` throws on non-serialisable options** (functions, class
  instances) instead of dropping them silently, and accepts a Next.js config
  function.
- **Library diagnostics go to stderr directly**, rate-limited, instead of
  through `console.warn` (where they could loop back into the logger).

## New API

- `init({ streams: false })` — skip the stdout/stderr capture.
- `shutdown()` — restore `console` and the streams and flush batching
  reporters; call it on graceful shutdown.
- `flushReporters()` — flush every Datadog / OTLP reporter.
- `withLogContext(logger)` — attach the active request context to a logger
  you call directly.
- `unpatchConsole()`, `sanitiseCorrelationId()`, `mapLogger()`,
  `parseLevel()`, `levelName()`, `serializeError()`, `toJsonSafe()`,
  `logObjectToJson()`.
- `FlushableReporter.flush()` now returns a promise (still safe to ignore).
- The log viewer accepts `?level=` and `?tag=` filters.
- OTLP headers from `OTEL_EXPORTER_OTLP_HEADERS` /
  `OTEL_EXPORTER_OTLP_LOGS_HEADERS`.

## Internals

`init()` state, the console patch, the stream capture, the request-context
store and the backend / reporter / preset registries are now process-wide
(`globalThis`). HMR re-runs and duplicate Turbopack bundles share them, so
patches no longer stack and a backend registered in one bundle is visible in
another.
