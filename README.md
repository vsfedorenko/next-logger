# @vsfedorenko/next-logger

[![npm version](https://img.shields.io/npm/v/@vsfedorenko/next-logger.svg)](https://www.npmjs.com/package/@vsfedorenko/next-logger)
[![npm downloads](https://img.shields.io/npm/dm/@vsfedorenko/next-logger.svg)](https://www.npmjs.com/package/@vsfedorenko/next-logger)
[![CI](https://github.com/vsfedorenko/next-logger/actions/workflows/ci.yml/badge.svg)](https://github.com/vsfedorenko/next-logger/actions/workflows/ci.yml)
[![license: MIT](https://img.shields.io/npm/l/@vsfedorenko/next-logger.svg)](./LICENSE)
[![bundle size](https://img.shields.io/bundlephobia/minzip/@vsfedorenko/next-logger)](https://bundlephobia.com/package/@vsfedorenko/next-logger)

> Languages: **English** | [Русский](README.ru.md) | [中文](README.zh.md)

A **universal structured logging kit for Next.js**. Every line your server
prints — `console.*` calls, Next.js' own output, raw writes to stdout and
stderr — flows through one level-controlled logger
([consola](https://github.com/unjs/consola) by default, pino or winston on
request) with pluggable reporters for **JSON**, **Sentry**, **Datadog**,
**OpenTelemetry** and more. Request IDs and deployment metadata are attached
automatically. Works with the App Router, Turbopack and Node.js
instrumentation — no custom server, no patching of Next.js internals.

> Upgrading from 0.9? See [docs/MIGRATION-1.0.md](docs/MIGRATION-1.0.md).

Inspired by [`sainsburys-tech/next-logger`](https://github.com/sainsburys-tech/next-logger),
which does the same with [pino](https://getpino.io). This package swaps pino
for consola and delivers configuration through an idiomatic `withLogger()`
config wrapper.

## Install

```sh
npm install @vsfedorenko/next-logger consola
# or
bun add @vsfedorenko/next-logger consola
```

`consola` is a peer dependency — install it alongside this package.

Requires Node.js 22 or newer (tested on 22, 24 and 26). It also runs under
Bun, including `bun --bun next start`; CI runs the built package on Bun 1.3.

## Quick start

Two steps.

**1. Wrap your Next.js config** (`next.config.ts`):

```ts
import { withLogger } from "@vsfedorenko/next-logger";

export default withLogger({ consola: { level: 4 } })({
  // ...your other next config
});
```

**2. Call `init()` from instrumentation** (`instrumentation.ts`, project root):

```ts
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { init } = await import("@vsfedorenko/next-logger");
    init();
  }
}
```

Done. Every `console.*` call on the server now flows through consola. Next.js'
own logs (build output, route compilation, etc.) are captured too — they share
the same `console.*` sink.

> A runnable example app lives in [`examples/basic/`](https://github.com/vsfedorenko/next-logger/tree/main/examples/basic).

## Configuration

`withLogger(options)` serialises `options` into the `NEXT_LOGGER_CONFIG`
environment variable via Next.js' validated `env` config key — inlined at
build time, read back at runtime. No "Unrecognized key" warning, works under
both webpack and Turbopack.

```ts
withLogger({
  consola: {
    level: 4,                          // debug
    formatOptions: { date: false },    // consola format options
  },
})
```

Only serialisable options are supported (`level`, `formatOptions`, …):
`withLogger` throws a `TypeError` naming the offending key if you pass a
function or a class instance, instead of silently dropping it. Register live
objects in `instrumentation.ts` with `defineReporter()` / `defineBackend()`
and reference them by name.

`withLogger(...)` also accepts a [config function](https://nextjs.org/docs/app/api-reference/config/next-config-js)
(`(phase, { defaultConfig }) => config`, sync or async).

### What `init()` routes

| Option            | Default | Effect                                                                 |
|-------------------|---------|------------------------------------------------------------------------|
| `console`         | `true`  | Route `console.{log,info,debug,warn,error}`, keeping each call's level. |
| `streams`         | `true`  | Route raw writes to `process.stdout` / `stderr` (output that bypasses `console`). |

`init({ console: false, streams: false })` builds the logger without touching
anything global — use `getLogger()` for manual logging.

`init()` is idempotent for the whole process: a second call, an HMR re-run, or
a second copy of the package loaded by Turbopack returns the logger built
first. `await shutdown()` undoes it — restores `console` and the streams and
flushes the batching reporters (Datadog, OTLP) — so call it on graceful
shutdown to send the last batch.

### Request context and deployment metadata

Everything routed from `console.*` and the streams carries:

- the fields of `LOG_METADATA` (a JSON object, e.g. `{"service":"web","version":"1.4.0"}`);
- the active request context — see [Correlation IDs](#correlation-ids) and
  `runWithLogContext`.

The fields are merged into the call's own object argument when it has one,
or appended as a trailing object:

```ts
console.info("order placed", { orderId: 42 });
// → info("order placed", { service: "web", requestId: "…", orderId: 42 })
```

`getLogger()` returns the plain backend logger; wrap it with
`withLogContext(getLogger())` to get the same behaviour for direct calls.

### Edge Runtime (middleware, `runtime = "edge"`)

The main entry can be imported in Edge code — middleware on Next.js 15,
`middleware.ts` on 16, and routes with `export const runtime = "edge"`.
`init()` can't run there (there is no instrumentation hook or output stream),
so `getLogger()` returns a logger that writes through `console`, with the tag
as a `[tag]` prefix. On `next start` Next.js forwards those calls to the
server process, where `init()` routes them like any other `console` call
(JSON included); on Vercel they land in the function logs.

```ts
import { getLogger } from "@vsfedorenko/next-logger";

getLogger().withTag("middleware").info("redirecting", request.nextUrl.pathname);
```

Next.js turns each forwarded call into one formatted string, so objects
logged in Edge code arrive inside `msg` rather than `args`, and it reports
edge `console.warn` as an error.

### Backends that write to `console`

When console patching is active, a logger implementation that itself prints
via `console.log`/`console.error` (a custom pretty-print backend, for example)
does not loop: re-entrant calls made from inside the logger are forwarded to
the ORIGINAL `console` methods. Output is preserved; the recursion is broken.

## Custom backend

`@vsfedorenko/next-logger` is backend-agnostic. The default backend is
`consola`, but you can register your own logging backend adapter — winston,
pino, loglevel, or anything that satisfies the `Logger` interface.

Register your own logging backend:

```ts
import { defineBackend, withLogger } from "@vsfedorenko/next-logger";

defineBackend("winston", (opts) => {
  const winston = createMyWinstonLogger(opts);
  return {
    level: winston.level,
    trace: (...a) => winston.verbose(...a),
    debug: (...a) => winston.debug(...a),
    info: (...a) => winston.info(...a),
    warn: (...a) => winston.warn(...a),
    error: (...a) => winston.error(...a),
    fatal: (...a) => winston.error(...a),
    log: (...a) => winston.info(...a),
    withTag: (tag) => winston.child({ tag }),
  };
});

// Use it:
withLogger({ backend: "winston" })({
  // ...your next config
});
```

### Built-in backends

| Backend   | Package  | Description                                                   |
|-----------|----------|---------------------------------------------------------------|
| `consola` | `consola`| Default — pretty output, pluggable reporters (JSON, Sentry).  |
| `pino`    | `pino`   | JSON-first, high performance. Optional peer dependency.       |
| `winston` | `winston`| Versatile, transport-based. Optional peer dependency.         |

Use `backend` in `withLogger` to select, and import the backend's subpath in
`instrumentation.ts` so it registers:

```ts
withLogger({ backend: "pino", backendOptions: { name: "api" } })
```

```ts
// instrumentation.ts
import "@vsfedorenko/next-logger/backends/pino";
```

The pino backend maps console-style arguments onto pino's
`(mergingObject, msg)` call: plain-object arguments are merged into the
record, the first `Error` becomes `err` (pino's standard serializer), other
objects land in `args`, and the strings, numbers and error messages form
`msg` (printf placeholders applied). So `console.error("payment failed",
err, { orderId })` becomes `{"err":{…},"orderId":…,"msg":"payment failed card declined"}`.

The winston backend passes arguments through unchanged, so winston's own
formats decide the output. `backendOptions.logger` names a logger in
`winston.loggers`; an unknown name fails at `init()` instead of silently
creating an empty logger.

## Log level

The level resolves in order:

1. `consola.level` from `withLogger`
2. `LOG_LEVEL` (numeric or named)
3. `NEXT_PUBLIC_LOG_LEVEL` (numeric or named)
4. `3` (info) — default

Named levels: `silent` (-∞), `fatal` (0), `error` (0), `warn` (1),
`log` (2), `info` (3), `success` (3), `debug` (4), `trace` (5), `verbose` (∞).

## Log format

Server-side output format, controlled by env var:

1. `LOG_FORMAT` (`text` or `json`)
2. `NEXT_PUBLIC_LOG_FORMAT` (same values)

Falling back to `text` (consola's default pretty reporter).

### `text` (default)

Human-readable, coloured in TTY, with timestamps — consola's built-in reporter.
Best for local development.

### `json`

Newline-delimited JSON to stdout (errors → stderr), suitable for structured-log
aggregators (Loki, Datadog, CloudWatch, Elasticsearch). Best for production.

```json
{"level":"info","type":"info","tag":"console","msg":"order 42 placed in 18 ms","date":"2026-07-12T10:00:00.000Z","args":[{"requestId":"…"}]}
```

Each line contains:

| Field   | Description                                                                  |
|---------|------------------------------------------------------------------------------|
| `level` | Named level (`error`/`warn`/`log`/`info`/`debug`/`trace`)                    |
| `type`  | Consola log type (e.g. `error`, `warn`, `info`, `success`, `ready`)          |
| `tag`   | The tag (`next.js`, `console`, `stdout`, …), `""` when untagged              |
| `msg`   | Every string, number and boolean argument plus error messages, in call order, joined with spaces; printf placeholders (`%s %d %i %f %j %o %O %%`) applied |
| `date`  | ISO 8601 timestamp                                                            |
| `args`  | The object, array and error arguments (omitted when none)                    |

Errors are serialised as `{ name, message, stack, cause, …own fields }` (so a
`code` or `status` survives). Circular references become `[Circular]`;
BigInts, `Map`, `Set`, dates and typed arrays get readable JSON forms.

### Reading JSON logs: `next-logger pretty`

The package ships a small command that turns JSON lines back into readable
ones, so you can keep `LOG_FORMAT=json` in production and still read the logs
on your machine or over SSH:

```bash
LOG_FORMAT=json next start | npx next-logger pretty
kubectl logs deploy/web | npx next-logger pretty --level warn
```

```text
10:00:00.000 READY [next.js] Ready in 1.2s
10:00:01.000 ERROR [console] payment failed requestId=r-1
    Error: card declined
        at charge (app/api/pay/route.ts:12:11)
```

It reads next-logger, pino and winston JSON lines; any other line (Next.js
banners, plain text) passes through unchanged. Options: `--level <level>`
(that level and more severe), `--tag <tag>`, `--no-time`, `--color` /
`--no-color` (colours are on for a terminal, and `NO_COLOR` turns them off).
The same formatter is available from code as
`import { prettyLine } from "@vsfedorenko/next-logger/pretty"`.

## Redaction

The **redaction reporter** is a middleware that strips sensitive data from log
entries before they reach a wrapped reporter. It protects every downstream
sink — JSON, pretty console, Sentry breadcrumb — with a single decorator.

```ts
// instrumentation.ts
import { init, getLogger, createJsonReporter, createRedactionReporter } from "@vsfedorenko/next-logger";

init();
const logger = getLogger();

const json = createJsonReporter();
const redacting = createRedactionReporter({ reporter: json });
logger.setReporters([redacting]);
```

Two redaction strategies run together:

1. **Pattern-based** — regexes matched against every string in a log entry
   (string args, error messages, object values). Ships with sensible defaults:
   emails, credit-card numbers, JWT tokens, and long hex/base64 API keys.

2. **Key-based** — when a plain-object arg contains a key whose name matches a
   known sensitive key (`password`, `token`, `apiKey`, …), the value is
   replaced, regardless of type. The original log object is never mutated — a
   sanitised shallow copy is forwarded.

| Input                                                | Output                                                       |
|------------------------------------------------------|--------------------------------------------------------------|
| `logger.info("ping admin@example.com")`              | `ping [REDACTED]`                                            |
| `logger.info("user", { name: "alice", password: "x" })` | `user` + `{ name: "alice", password: "[REDACTED]" }`     |

### Options

| Option        | Type                 | Default              | Description                                                |
|---------------|----------------------|----------------------|------------------------------------------------------------|
| `reporter`    | `ConsolaReporter`    | *(required)*         | The wrapped reporter that receives sanitised log objects.  |
| `patterns`    | `(RegExp \| string)[]` | built-in defaults  | Regex patterns applied to strings. Replaces the defaults.  |
| `keys`        | `string[]`           | built-in defaults    | Sensitive object-key names (case-insensitive substring).   |
| `replacement` | `string`             | `"[REDACTED]"`       | Replacement text for every match.                          |

```ts
// Custom patterns + keys + replacement
const redacting = createRedactionReporter({
  reporter: createJsonReporter(),
  patterns: [/ORD-\d{6}/g],        // order numbers only (replaces defaults)
  keys: ["ssn", "taxId"],          // replaces default keys
  replacement: "***",
});
```

Pass `patterns` or `keys` to **replace** the defaults (merging is intentional
opt-in — a caller that supplies them owns the full set).

## Pino

The **pino reporter** bridges every consola log entry into a
[pino](https://getpino.io) logger. For teams already invested in pino —
transports, destinations, pipelines, tooling — it lets `next-logger` feed
pino without giving up consola's level control, console patching, or other
reporters. Consola remains the single sink; pino becomes one of its outputs.

```ts
// instrumentation.ts
import { init, getLogger } from "@vsfedorenko/next-logger";
import { createPinoReporter } from "@vsfedorenko/next-logger/reporters/pino";

init();
const logger = getLogger();
logger.addReporter(createPinoReporter({ options: { name: "api" } }));
```

`pino` is an **optional** peer dependency — install it only when you use this
reporter:

```sh
npm install pino
```

If `pino` isn't installed, the reporter resolves its dynamic import once,
caches the failure, and becomes a silent no-op — safe to attach
unconditionally.

Consola log levels map onto pino levels as follows:

| Consola level             | Pino level |
|---------------------------|------------|
| `error` / `fatal` (0)     | `error`    |
| `warn` (1)                | `warn`     |
| `log` (2)                 | `info`     |
| `info` / `success` (3)    | `info`     |
| `debug` (4)               | `debug`    |
| `trace` / `verbose` (5)   | `trace`    |

Each entry is forwarded as `logger.<level>(mergeContext, msg)`:

- **`msg`** — string arguments and `logObj.message` joined into the primary
  message.
- **`tag`** — the consola tag, passed as a `tag` field in the merge context.
- **structured args** — `Error` instances (`{ name, message, stack }`) and
  plain objects are merged into the context keyed by argument position.

### Options

| Option    | Type            | Default      | Description                                                       |
|-----------|-----------------|--------------|-------------------------------------------------------------------|
| `options` | `PinoOptions`   | *(none)*     | Options forwarded to the lazily-resolved `pino()` factory.        |
| `logger`  | `PinoLogger`    | *(none)*     | A pre-built pino instance. Skips the factory call when supplied.  |

Pass `options` to let the reporter build its own pino logger, or `logger` to
inject one you've already configured (transports, destinations, custom
levels). The two are mutually exclusive — `logger` wins.

## Winston

The **winston backend** replaces the default consola sink with a
[winston](https://github.com/winstonjs/winston) logger. For teams already
invested in winston — transports, formats, custom levels, log files — it lets
`next-logger` route all output through winston directly. Winston becomes the
single sink instead of consola.

```ts
// instrumentation.ts
import { init } from "@vsfedorenko/next-logger";
import { registerWinstonBackend } from "@vsfedorenko/next-logger/backends/winston";

registerWinstonBackend();
init();
```

Select the backend in your Next config:

```ts
// next.config.ts
import { withLogger } from "@vsfedorenko/next-logger";

withLogger({ backend: "winston", backendOptions: { level: "info" } })({
  // ...your next config
});
```

`winston` is an **optional** peer dependency — install it only when you use
this backend:

```sh
npm install winston
```

If `winston` isn't installed, the adapter throws a clear error with install
instructions when the backend is selected.

Consola log levels map onto winston levels as follows:

| Consola level             | Winston level |
|---------------------------|---------------|
| `error` / `fatal` (0)     | `error`       |
| `warn` (1)                | `warn`        |
| `log` (2)                 | `info`        |
| `info` / `success` (3)    | `info`        |
| `debug` (4)               | `debug`       |
| `trace` / `verbose` (5)   | `verbose`     |

All arguments are passed through to the underlying winston level method
verbatim — no serialisation or string-joining is applied, so winston's own
formatting, splat handling, and transport pipelines receive the original
values.

`withTag(tag)` creates a child logger via `winston.child({ tag })`, carrying
the tag as a persistent binding on every subsequent log entry.

## Datadog

The **Datadog Logs reporter** batches log entries and ships them to the
[Datadog Logs intake](https://docs.datadoghq.com/logs/log_collection/?tab=http) over plain `fetch` — **zero dependencies**: no `@datadog/*` packages are installed or required. The API key is read from the environment (`DATADOG_API_KEY` / `DD_API_KEY`) at reporter creation, never from config.

```ts
// instrumentation.ts
import { init, getLogger } from "@vsfedorenko/next-logger";
import { createDatadogLogsReporter } from "@vsfedorenko/next-logger/reporters/datadog";

init();
const logger = getLogger();
logger.addReporter(
  createDatadogLogsReporter({
    service: "my-next-app",
    env: process.env.NODE_ENV,
    ddtags: "team:web",
  }),
);
```

Entries buffer and flush when `batchSize` entries accumulate or every
`flushIntervalMs` — whichever comes first. `flush()` returns a promise that
settles when the requests in flight are done; every batching reporter is
also flushed on `beforeExit` and by `shutdown()`. Failures never throw from
`log()`: a network error or a non-2xx response (a wrong API key, say) is
reported on stderr, at most once a minute per message. Without an API key
the reporter warns once and becomes a silent no-op. Each entry carries its
own `date` and the tag as `logger.name`.

### Options

| Option             | Type     | Default                                          | Description                                          |
|--------------------|----------|--------------------------------------------------|------------------------------------------------------|
| `site`             | string   | `datadoghq.com`                                  | Datadog site — the `<site>` in `http-intake.logs.<site>`. |
| `service`          | string   | *(none)*                                         | The `service` attribute on every entry.              |
| `env`              | string   | *(none)*                                         | Added as `env:<value>` tag on every entry.           |
| `ddtags`           | string   | *(none)*                                         | Comma-separated `key:value` tags on every entry.     |
| `intakeUrl`        | string   | `https://http-intake.logs.<site>/api/v2/logs`   | Full intake URL override (self-hosted / tests).      |
| `batchSize`        | number   | `50`                                             | Entries per flush batch.                             |
| `flushIntervalMs`  | number   | `5000`                                           | Max wait before a partial batch flushes.             |

## OpenTelemetry (OTLP)

The **OTLP logs reporter** batches log records and ships them to any
OpenTelemetry Collector via OTLP/HTTP JSON (`/v1/logs`) over plain `fetch`
— **zero dependencies**: no `@opentelemetry/*` packages are installed or
required. The endpoint is resolved from the spec-defined environment
variables at reporter creation, never from config.

```ts
// instrumentation.ts
import { init, getLogger } from "@vsfedorenko/next-logger";
import { createOtlpLogsReporter } from "@vsfedorenko/next-logger/reporters/otlp";

init();
const logger = getLogger();
logger.addReporter(
  createOtlpLogsReporter({
    serviceName: "my-next-app", // or set OTEL_SERVICE_NAME
  }),
);
```

Environment resolution (spec-compliant):

| Variable                            | Meaning                                            |
|-------------------------------------|----------------------------------------------------|
| `OTEL_EXPORTER_OTLP_LOGS_ENDPOINT`  | Full logs endpoint, wins over the generic base.     |
| `OTEL_EXPORTER_OTLP_ENDPOINT`       | Generic base — `/v1/logs` is appended per spec.     |
| `OTEL_SERVICE_NAME`                 | Resource `service.name` when `serviceName` is unset.|

Entries map to OTLP `LogRecord`s following the OTLP/JSON encoding: the
message is the `body` (`{ "stringValue": … }`), object arguments become
`arg_N` attributes encoded as `AnyValue`s (`kvlistValue`, `intValue`, …),
errors become `arg_N.exception` (`type`, `message`, `stacktrace`), the tag
becomes `log.tag`, and `service.name` rides the resource. Severities use the
spec's numbers: error 17, warn 13, info 9, debug 5, trace 1, fatal 21.
Request headers also come from `OTEL_EXPORTER_OTLP_HEADERS` /
`OTEL_EXPORTER_OTLP_LOGS_HEADERS` (`key=value,key2=value2`). Records buffer and flush when `batchSize` accumulate or
every `flushIntervalMs`; the explicit `flush()` ships tail records from a
shutdown hook. Failures never throw from `log()`: a failed batch is
dropped with a single stderr warning. Without an endpoint the reporter
warns once and becomes a silent no-op.

### Options

| Option                | Type     | Default                          | Description                                       |
|-----------------------|----------|----------------------------------|---------------------------------------------------|
| `endpoint`            | string   | *(env resolution)*               | Full collector endpoint override.                 |
| `serviceName`         | string   | `OTEL_SERVICE_NAME`              | Resource `service.name`.                          |
| `resourceAttributes`  | object   | *(none)*                         | Extra resource attributes.                        |
| `scopeName`           | string   | `@vsfedorenko/next-logger`       | Scope name for the emitted `scopeLogs`.           |
| `headers`             | object   | *(none)*                         | Extra headers (vendor gateway auth etc.).         |
| `batchSize`           | number   | `50`                             | Records per flush batch.                          |
| `flushIntervalMs`     | number   | `5000`                           | Max wait before a partial batch flushes.          |

## Dev Log Viewer (`/__logs`)

A development-only log viewer: a ring-buffer reporter captures everything
flowing through the logger and a ready-made route handler serves it at
`/__logs`. Zero dependencies, zero client-side JS.

```ts
// instrumentation.ts — attach the capture reporter in dev only
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs" && process.env.NODE_ENV !== "production") {
    const { init } = await import("@vsfedorenko/next-logger");
    const logger = init();
    logger.addReporter(createLogViewerReporter());
  }
}
```

```ts
// app/__logs/route.ts — serve the page
import { logViewerHandler } from "@vsfedorenko/next-logger/log-viewer";
export const GET = logViewerHandler;
```

- `GET /__logs` — dependency-free HTML table (auto-refresh every 5s,
  level colors, expandable extras).
- `GET /__logs?format=json` — the raw entries as JSON for tooling or a
  custom UI.
- `?level=warn` (a name or number) keeps that level and more severe;
  `?tag=next.js` keeps one tag. Both combine with `format=json`.

The buffer lives on `globalThis` (registered symbol) so the
instrumentation bundle and the route bundle — which Turbopack keeps as
separate module instances — share one ring. It is bounded (default 500
entries; `capacity` option) and returned entries are copies. In
production the handler answers 404 without touching the store — attach
the reporter in dev only and the buffer never fills.

## Plugins (`defineReporter` / `definePreset`)

The logger config crosses the build→runtime boundary as JSON, so it can only
carry serialisable values — but reporters are live objects. The plugin system
bridges the gap: register **behaviour at runtime** under a stable name, then
**reference it by name** from the serialisable config. Functions cannot cross
the build→runtime boundary — names can.

### `defineReporter()`

Register a named reporter factory (in `instrumentation.ts`, where real code
runs). The factory receives the serialisable options from the config and
returns a consola reporter; read secrets from the environment inside the
factory (same policy as built-in reporters). Re-registering replaces.

```ts
// instrumentation.ts
import {
  defineReporter,
  definePreset,
  init,
} from "@vsfedorenko/next-logger";
import { createDatadogLogsReporter } from "@vsfedorenko/next-logger/reporters/datadog";

defineReporter("datadog", (options) =>
  createDatadogLogsReporter(options as { service?: string }),
);

export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    init();
  }
}
```

```ts
// next.config.ts — reference the reporter by name (serialisable)
import { withLogger } from "@vsfedorenko/next-logger";

export default withLogger({
  reporters: [{ name: "datadog", options: { service: "my-app" } }],
})({ /* … */ });
```

At `init()` the specs resolve into live reporters and are appended to the
built consola instance. The `"json"` reporter factory ships built-in
(`{ name: "json" }`); network reporters stay on their subpath entries to keep
optional peers tree-shakeable. Unknown names fail loudly at `init()` with the
list of registered factories — a typo never silently drops logs.

Reporters attach only to consola-based loggers; other backends (pino/winston)
bring their own destinations and ignore reporter specs.

### `definePreset()`

Bundle a backend + reporter list under one name, then select the whole stack
with a single string in `next.config.ts`:

```ts
// instrumentation.ts
definePreset("production", {
  consola: { level: 3, formatOptions: { date: true } },
  reporters: [{ name: "json" }, { name: "datadog", options: { service: "my-app" } }],

// A bare factory-name string is shorthand for { name }: reporters: ["json"]
// works when there are no options to pass.
});

definePreset("development", {
  consola: { level: 5 },
});
```

```ts
// next.config.ts
export default withLogger({ preset: "production" })({ /* … */ });
```

Preset expansion rules:

- Explicit keys in `withLogger({...})` win over the preset's.
- The preset's `consola` options fill gaps under the raw config's own
  (raw wins on conflicting keys).
- A live consola instance/factory in the raw config wins outright.
- `reporters` from the raw config replaces the preset's list wholesale.
- Unknown preset names throw at `init()` — typos fail loudly.

Presets are just data: keep per-environment stacks (`"production"`,
`"development"`, `"ci"`) in version control and switch environments by
changing one string.

### Ship reusable setups as an npm package

Register factories and presets from an npm package, then reference them by
name — your whole logging setup becomes a one-line import:

```ts
// my-logger-kit.ts — an npm package of your logging setup
import { defineReporter, definePreset } from "@vsfedorenko/next-logger";
import { createDatadogLogsReporter } from "@vsfedorenko/next-logger/reporters/datadog";

// A reusable reporter factory: options come from config, secrets from env.
defineReporter("datadog", (options) =>
  createDatadogLogsReporter(options as { service: string }),
);

// A named bundle of config: backend + level + reporter references.
definePreset("acme-prod", {
  consola: { level: 1 },
  reporters: [{ name: "datadog", options: { service: "web" } }],
});
```

```ts
// next.config.ts — reference everything by name
import { withLogger } from "@vsfedorenko/next-logger";
export default withLogger({ preset: "acme-prod" })({ /* … */ });
```

```ts
// instrumentation.ts — runtime side: import the kit so factories exist
// before init() resolves the config
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    await import("./my-logger-kit");
    const { init } = await import("@vsfedorenko/next-logger");
    init();
  }
}
```

Registry helpers: `getReporter` / `hasReporter` / `removeReporter`,
`resolveReporters` (spec → live reporter), `hasPreset` / `removePreset` /
`getPreset` (all exported from the root).

## Browser / Client Components

The server entry patches `console.*`, which only makes sense in Node.js. For
Client Components or any browser-side code, use the
**`@vsfedorenko/next-logger/browser`** subpath:

```ts
"use client";
import { logger } from "@vsfedorenko/next-logger/browser";

export function MyComponent() {
  logger.info("rendered");
  logger.warn("deprecation notice");
  return <div>…</div>;
}
```

This entry builds a consola instance from env-driven defaults (same level
resolution: `LOG_LEVEL` → `NEXT_PUBLIC_LOG_LEVEL` → `3`), without any
server-side patching. For build-time-inlined levels visible in the browser
bundle, use `NEXT_PUBLIC_LOG_LEVEL`.

## How it works

1. **Config wrapper** (`withLogger`, build time) — serialises logger options
   into `NEXT_LOGGER_CONFIG` via Next's `env` key. Next inlines this at build
   time, so the runtime reads it as `process.env.NEXT_LOGGER_CONFIG` with no
   file-system or Next.js-internal imports.

2. **Console patch** (`patches/console.ts`) — wraps
   `console.{log,debug,info,warn,error}` so every call goes through the
   logger at its own level (`log` and `info` map to `info`). Next.js' own
   logger prints through the same `console`, so its output is covered without
   touching Next.js internals (which Turbopack bundles out of reach anyway).

3. **Stream capture** (`patches/capture.ts`) — wraps `process.stdout.write`
   and `process.stderr.write` for output that bypasses `console`. One `write()`
   is one entry (a stack trace stays together), partial lines are held until
   their newline, and spinner redraws pass through untouched.

4. **Next.js classifier** (`patches/next.ts`) — tags a line `next.js` when it
   starts with a Next.js marker (`▲ ✓ ● ○ ⚠ ⨯ ✗`, optionally behind `ℹ`), is a
   request log (`GET /path 200 in 716ms`, level from the status) or opens with
   a known bracketed component prefix (`[browser]`, `[Fast Refresh]`, `[HMR]`,
   `[MDX]` …; an app's own `[auth] …` stays `console`). Everything else is tagged
   `console`, `stdout` or `stderr` — never dropped.

5. **Reentrancy guard** (`core/guard.ts`) — while the logger runs, the
   patches step aside, so the logger's own output (and a reporter that prints
   through `console`) is never captured again. All of this state is
   process-wide (`globalThis`), so HMR re-runs and duplicate Turbopack copies
   of the package share one patch, one capture, one request-context store
   and one set of registries.

### Empty-message skipping

The patch skips printing when a message is **empty** — no arguments, or only
`undefined`/`null`/`""` (values that carry no diagnostic value and would
render as a bare tag line under consola). This mirrors Next.js' own behaviour,
where `prefixedLog` drops the prefix when the message is empty.

Falsy-but-present values (`0`, `false`) are **not** considered empty and are
printed normally.

### Turbopack note

Next.js' **startup banner** (`▲ Next.js`, `✓ Ready`, …) prints *before* the
instrumentation hook runs, so those specific lines are not captured. Any log
emitted after boot — route compilation, request-time output, your own
`console.*` calls — flows through the patch normally.

## Log sampling

High-volume loggers (per-request logs, hot-loop debug traces, chatty
dependencies) can drown a log aggregator. Log sampling drops a deterministic
fraction of log calls so you see a representative sample instead of every
single entry.

### `LOG_SAMPLE_RATE`

Set `LOG_SAMPLE_RATE` (a float between `0.0` and `1.0`) to configure the
default sampling ratio. The default is `1.0` — log everything.

```bash
# Keep ~10% of sampled log calls.
LOG_SAMPLE_RATE=0.1 next dev
```

Resolve the configured rate at runtime:

```ts
import { resolveSampleRate } from "@vsfedorenko/next-logger";

const rate = resolveSampleRate(); // 0.1 (or 1.0 when unset)
```

### `sampleLogger`

Wrap any `Logger` so each log call is sampled at the given rate. The
returned logger preserves `withTag` — a child logger is sampled independently
with its own counter, so tagging doesn't change the effective ratio.

```ts
import { getLogger, sampleLogger } from "@vsfedorenko/next-logger";

// Keep ~10% of entries from a noisy logger.
const noisy = sampleLogger(getLogger(), 0.1);

noisy.info("request handled", { path: "/healthz" });
noisy.withTag("db").debug("query"); // still ~10%
```

`error` and `fatal` calls are never sampled — dropping errors to save volume
is almost never intended. Pass `{ always: [] }` as the third argument to
sample every method, or list the methods that must always pass.

### `createSamplingWrapper`

For non-logger use cases, `createSamplingWrapper` returns a low-level sampler
you can wrap any side-effecting function in. Sampling is **deterministic**
(counter-based, no RNG): `rate = 0.1` calls the wrapped function exactly once
every 10 invocations, so the long-run ratio tracks the target exactly and
tests are reproducible.

```ts
import { createSamplingWrapper } from "@vsfedorenko/next-logger";

const sample = createSamplingWrapper(0.1); // keep 1 in 10
sample(() => sendAnalytics("pageview"));
```

| `rate` | behaviour                                   |
|--------|---------------------------------------------|
| `≥ 1`  | always calls                                |
| `≤ 0`  | never calls                                 |
| `0–1`  | deterministic fraction (e.g. `0.1` → 1/10)  |

## Correlation IDs

Every request gets a unique correlation ID (or reuses the one carried by the
`X-Request-ID` header) that flows through the same `AsyncLocalStorage` used by
the request-scoped logger — so it appears in every log entry for that request
with zero manual threading.

Everything logged while the request is handled — `console.*` included —
carries `{ requestId }`. The incoming `X-Request-ID` header is only trusted
when it is at most 128 printable characters without spaces or quotes
(`sanitiseCorrelationId`); anything else (a newline that could forge a log
line, a huge value) is replaced by a fresh UUID.

### `correlationMiddleware`

A wrapper for route handlers: it reads `X-Request-ID` (generating a UUIDv4
when it is missing or unsafe) and runs the handler inside a log scope that
carries it.

```ts
// app/api/orders/route.ts
import { correlationMiddleware, getCorrelationId } from "@vsfedorenko/next-logger";

const withCorrelation = correlationMiddleware();

export function GET(request: Request) {
  return withCorrelation(request, () => {
    console.info("listing orders"); // → carries { requestId }
    return Response.json({ ok: true, correlationId: getCorrelationId() });
  });
}
```

Middleware runs in a separate invocation, so it can't share that scope with
the route. Give the request an ID there with `withCorrelationHeader` and the
route's wrapper picks up the same one:

```ts
// middleware.ts (or proxy.ts on Next.js 16)
import { NextResponse, type NextRequest } from "next/server";
import { withCorrelationHeader } from "@vsfedorenko/next-logger";

export function middleware(request: NextRequest) {
  const headers = withCorrelationHeader(request);
  return NextResponse.next({ request: { headers } });
}
```

Because the ID is stored in the `LogContext`, `createRequestLogger`
automatically appends it to every log entry — no extra wiring.

### `getOrCreateCorrelationId`

Returns the correlation ID for the current scope, generating and caching a
UUIDv4 when none exists yet. Repeat calls within the same scope return the
same value.

```ts
import { runWithLogContext, getOrCreateCorrelationId } from "@vsfedorenko/next-logger";

runWithLogContext({}, () => {
  const id = getOrCreateCorrelationId(); // generated + cached
  const again = getOrCreateCorrelationId(); // same id
});
```

### `setCorrelationId` / `getCorrelationId`

Explicit access. `setCorrelationId` writes into the active scope (must be
called inside `runWithLogContext`); `getCorrelationId` is read-only and
returns `null` when no scope is active.

```ts
import { runWithLogContext, setCorrelationId, getCorrelationId } from "@vsfedorenko/next-logger";

runWithLogContext({}, () => {
  setCorrelationId("my-trace-id");
  getCorrelationId(); // "my-trace-id"
});

getCorrelationId(); // null (no scope)
```

| Function                  | Generates? | Behaviour when no scope active            |
|---------------------------|------------|-------------------------------------------|
| `getCorrelationId`        | no         | returns `null`                            |
| `getOrCreateCorrelationId`| yes        | returns an ephemeral UUID (not persisted) |
| `setCorrelationId`        | n/a        | throws                                    |

## Structured metadata

Attach a fixed bag of structured fields to every log entry produced by a
logger, without threading them into every call site by hand. This is the
`logger.with({ requestId, userId })` fluent API — a base context that every
downstream log call inherits.

### `withMetadata`

Wrap any `Logger` so each log call carries the metadata:

```ts
import { getLogger, withMetadata } from "@vsfedorenko/next-logger";

const logger = withMetadata(getLogger(), { requestId: "abc", userId: 42 });

logger.info("processing");          // → info("processing", { requestId: "abc", userId: 42 })
logger.info("done", { ms: 12 });     // → info("done", { requestId: "abc", userId: 42, ms: 12 })
logger.withTag("db").info("query");  // child logger preserves the metadata
```

**Merge rules** (applied to each argument):

| Argument type             | Behaviour                                                            |
|---------------------------|----------------------------------------------------------------------|
| String / number / boolean | Metadata appended as a trailing object argument                      |
| Plain object              | Metadata keys merged in (per-call keys override metadata on collision) |
| `Error` / `Date` / array  | Forwarded verbatim; metadata appended as a trailing object argument  |
| Empty metadata `{}`       | Arguments forwarded unchanged (no trailing object)                   |

`withTag(tag)` returns a **child logger that preserves the metadata** — tagging
never drops the base context. The original argument and metadata objects are
never mutated; new objects are produced per call.

### `LOG_METADATA` / `resolveMetadataFromEnv`

Set deployment-wide metadata (service name, version, region) once via the
`LOG_METADATA` environment variable — a JSON object. `init()` attaches it to
everything routed from `console.*` and the output streams:

```bash
LOG_METADATA='{"service":"api","version":"1.0"}' next start
```

For a logger you call directly, wrap it yourself:

```ts
import { getLogger, withMetadata, resolveMetadataFromEnv } from "@vsfedorenko/next-logger";

const logger = withMetadata(getLogger(), resolveMetadataFromEnv());
logger.info("boot"); // → info("boot", { service: "api", version: "1.0" })
```

`resolveMetadataFromEnv()` is non-fatal: a missing, empty, malformed, or
non-object value (arrays, primitives) returns `{}` rather than crashing boot.

## Differences from `sainsburys-tech/next-logger`

| Concern           | sainsburys-tech (pino)                        | this package (consola)                          |
|-------------------|-----------------------------------------------|-------------------------------------------------|
| Backend           | pino (JSON to stdout)                         | consola (pretty by default)                     |
| Config delivery   | `next-logger.config.js` + preload             | `withLogger()` wrapper (idiomatic, type-safe)   |
| Interception      | patches `next/dist/build/output/log`          | wraps the `console.*` sink — no Next internals patched         |
| Arg normalisation | custom `hooks.logMethod`                      | not needed — consola handles console-style args |
| Child logger      | `logger.child({ name })`                      | `consola.withTag(tag)`                          |
| `trace` level     | falls back to `debug` (Winston has no trace)  | native — consola has `trace`                    |
| Default level     | hardcoded `debug`                             | env-driven (`LOG_LEVEL`)                        |
| Turbopack         | `require.cache` patch breaks                  | console-sink — works                            |
| Language          | plain JS (CommonJS)                           | TypeScript (CJS output)                         |

## Contributing

Contributions are welcome! Please read the [Contributing guide](./CONTRIBUTING.md)
for the dev setup, project structure, and conventions before opening a pull
request. By participating you agree to follow the
[Code of Conduct](./CODE_OF_CONDUCT.md).

## License

MIT
