# Contributing

Thanks for your interest in contributing! This is a small project — no bureaucracy, just keep it clean and tested.

## Dev setup

```sh
git clone https://github.com/vsfedorenko/next-logger.git
cd next-logger
bun install
```

## Project structure

Layered — dependencies point **down only**:

```
src/
  index.ts            — server entry (public barrel)
  browser.ts          — client entry (no patching, env-driven consola)
  init.ts             — runtime: init / getLogger / shutdown
  log-viewer.ts       — dev viewer entry: route handler + public API
  core/               — kernel: Logger contract, levels, env defaults,
                         argument → record normalisation, registries,
                         process-wide singletons, the reentrancy guard
  cli/                — `next-logger pretty` formatter (JSON lines → text)
  bin/                — the `next-logger` command
  reporters/          — json, redaction, batching engine, datadog, otlp,
                         pino bridge, sentry
  patches/            — console patch, stdout/stderr capture, Next.js
                         output classifier
  features/           — request context, correlation IDs, metadata,
                         sampling (wrap a Logger)
  viewer/             — dev viewer internals: store, reporter, HTML
  backends/           — consola (default), pino, winston adapters
  config/             — withLogger (build time), config loading/resolution,
                         plugin registries, buildLogger
e2e/                 — real Next.js apps (consola, pino, winston) + driver tests
examples/basic/      — runnable example app
```

Layers, lowest first — a module imports only from its own layer and the
layers below it (ESLint enforces this):

1. `core`
2. `reporters`, `patches`, `features`, `viewer`, `cli` (the `cli` layer and
   `bin/` may use `core` only)
3. `backends`
4. `config`
5. entries (`index`, `init`, `browser`, `log-viewer`)

Public entry files and the `backends/` / `reporters/` files are **pinned** by
the package `exports` map — moving them breaks consumers.

State that must survive HMR and duplicate Turbopack bundles (registries,
patches, the request-context store) goes through `globalSingleton()` in
`core/global.ts`, never module scope.

## Commands

```sh
bun install           # install (bun workspaces)
bun run test          # unit tests (vitest)
bun run lint          # eslint, zero warnings allowed
bun run typecheck     # sources and tests
bun run build         # tsc → packages/next-logger/dist/
bun run test:e2e      # e2e on real Next.js apps (consola, pino, winston fixtures)
```

## Code style

- TypeScript strict mode. No `as any`, `@ts-ignore`, or `@ts-expect-error`.
- Match existing patterns — read the file before editing.
- Keep changes minimal and focused. A bug fix shouldn't refactor surrounding code.
- Every behaviour change comes with a test; output that reaches users (JSON shape, wire formats) is pinned by tests.

## Commit conventions

Conventional commits (`feat:`, `fix:`, `chore:`, `docs:`, `ci:`, `refactor:`). Look at `git log` for examples.

## Pull requests

1. Fork and branch from `main`.
2. Run `npm test` before submitting.
3. If you changed interception/patching logic, run `bun run test:e2e` too.
4. Keep PRs small and focused — one feature or fix per PR.

## Reporting bugs

Use the GitHub issue templates. Include your Next.js version, next-logger version, and bundler (Turbopack/webpack). Set `LOG_FORMAT=json` and include the relevant log output.
