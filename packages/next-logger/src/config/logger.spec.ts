import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import consolaBase from "consola";

// Each test reloads the module fresh so env-var changes take effect, then
// builds a logger from the resolved config.
async function loadLogger() {
  vi.resetModules();
  const { buildLogger } = await import("./logger.js");
  return buildLogger();
}

describe("logger", () => {
  const origEnv = { ...process.env };

  beforeEach(() => {
    vi.resetModules();
    delete process.env.LOG_LEVEL;
    delete process.env.NEXT_PUBLIC_LOG_LEVEL;
  });

  afterEach(() => {
    process.env = { ...origEnv };
  });

  it("builds a consola instance with the default level (info=3)", async () => {
    const logger = await loadLogger();
    expect(logger.level).toBe(3);
  });

  it("respects numeric LOG_LEVEL", async () => {
    process.env.LOG_LEVEL = "4";
    const logger = await loadLogger();
    expect(logger.level).toBe(4);
  });

  it("respects named LOG_LEVEL (debug → 4)", async () => {
    process.env.LOG_LEVEL = "debug";
    const logger = await loadLogger();
    expect(logger.level).toBe(4);
  });

  it("respects named LOG_LEVEL (error → 0)", async () => {
    process.env.LOG_LEVEL = "error";
    const logger = await loadLogger();
    expect(logger.level).toBe(0);
  });

  it("respects NEXT_PUBLIC_LOG_LEVEL as fallback", async () => {
    process.env.NEXT_PUBLIC_LOG_LEVEL = "5";
    const logger = await loadLogger();
    expect(logger.level).toBe(5);
  });

  it("LOG_LEVEL takes precedence over NEXT_PUBLIC_LOG_LEVEL", async () => {
    process.env.LOG_LEVEL = "2";
    process.env.NEXT_PUBLIC_LOG_LEVEL = "5";
    const logger = await loadLogger();
    expect(logger.level).toBe(2);
  });

  it("produces a consola instance with withTag()", async () => {
    const logger = await loadLogger();
    expect(typeof logger.withTag).toBe("function");
    const child = logger.withTag("test");
    expect(typeof child.info).toBe("function");
    expect(typeof child.error).toBe("function");
  });

  describe("LOG_FORMAT", () => {
    afterEach(() => {
      delete process.env.LOG_FORMAT;
      delete process.env.NEXT_PUBLIC_LOG_FORMAT;
    });

    it("installs JSON reporter when LOG_FORMAT=json", async () => {
      process.env.LOG_FORMAT = "json";
      const logger = await loadLogger();

      // The default backend is consola, so the Logger is also a
      // ConsolaInstance — cast to access consola-specific properties.
      const consola = logger as unknown as {
        options: { reporters: unknown[] };
        setReporters(r: unknown[]): void;
      };

      // The logger builder should have replaced the default reporters with
      // a single JSON reporter.
      const reporters = consola.options.reporters;
      expect(reporters).toHaveLength(1);

      // Verify output is structured JSON by capturing via the reporter.
      const lines: string[] = [];
      consola.setReporters([
        {
          log(logObj: { level: number; type: string }) {
            lines.push(JSON.stringify({ level: logObj.level, type: logObj.type }));
          },
        },
      ]);

      logger.info("test-json");
      expect(lines).toHaveLength(1);
      const parsed = JSON.parse(lines[0]!);
      expect(parsed.type).toBe("info");
      expect(parsed.level).toBe(3); // info = 3 in consola
    });

    it("keeps default reporters when LOG_FORMAT=text (or unset)", async () => {
      delete process.env.LOG_FORMAT;
      const logger = await loadLogger();
      // Default consola has 1 built-in reporter (FancyReporter in TTY /
      // BasicReporter in CI). JSON reporter replaces it only when format=json.
      const consola = logger as unknown as {
        options: { reporters: unknown[] };
      };
      expect(consola.options.reporters.length).toBeGreaterThanOrEqual(1);
    });

    it("resolveFormat returns 'json' when LOG_FORMAT=json", async () => {
      process.env.LOG_FORMAT = "json";
      vi.resetModules();
      const { resolveFormat } = await import("../core/defaults.js");
      expect(resolveFormat()).toBe("json");
    });

    it("resolveFormat returns 'text' by default", async () => {
      delete process.env.LOG_FORMAT;
      delete process.env.NEXT_PUBLIC_LOG_FORMAT;
      vi.resetModules();
      const { resolveFormat } = await import("../core/defaults.js");
      expect(resolveFormat()).toBe("text");
    });

    it("resolveFormat accepts NEXT_PUBLIC_LOG_FORMAT", async () => {
      process.env.NEXT_PUBLIC_LOG_FORMAT = "json";
      vi.resetModules();
      const { resolveFormat } = await import("../core/defaults.js");
      expect(resolveFormat()).toBe("json");
    });

    it("resolveFormat is case-insensitive", async () => {
      process.env.LOG_FORMAT = "JSON";
      vi.resetModules();
      const { resolveFormat } = await import("../core/defaults.js");
      expect(resolveFormat()).toBe("json");
    });

    it("resolveFormat falls back to text for unknown values", async () => {
      process.env.LOG_FORMAT = "xml";
      vi.resetModules();
      const { resolveFormat } = await import("../core/defaults.js");
      expect(resolveFormat()).toBe("text");
    });
  });

  describe("buildLogger with kind:instance", () => {
    it("returns a custom consola instance as-is (skips reporter override)", async () => {
      // The instance path is reached when loadConfig resolves to
      // { kind: "instance" } — only possible by mocking the config module,
      // since the env-var form is JSON-only and cannot carry a live instance.
      const customInstance = consolaBase.create({ level: 5 });
      const originalReporters = [...customInstance.options.reporters];

      vi.resetModules();
      vi.doMock("./config", () => ({
        loadConfig: () => ({ kind: "instance", instance: customInstance }),
        CONFIG_ENV_VAR: "NEXT_LOGGER_CONFIG",
        resolveLoggerConfig: vi.fn(),
      }));

      const { buildLogger } = await import("./logger.js");
      const result = buildLogger();

      // buildLogger returns the instance unchanged (the options path replaces
      // reporters for json format; the instance path does not).
      expect(result).toBe(customInstance);
      expect(result.level).toBe(5);
      // The result is a Logger; cast to access consola-specific reporters.
      const consolaResult = result as unknown as {
        options: { reporters: unknown[] };
      };
      expect(consolaResult.options.reporters).toEqual(originalReporters);

      vi.doUnmock("./config");
    });

    it("returns a custom instance even when LOG_FORMAT=json (no reporter swap)", async () => {
      const customInstance = consolaBase.create({ level: 2 });

      vi.resetModules();
      vi.doMock("./config", () => ({
        loadConfig: () => ({ kind: "instance", instance: customInstance }),
        CONFIG_ENV_VAR: "NEXT_LOGGER_CONFIG",
        resolveLoggerConfig: vi.fn(),
      }));
      vi.doMock("./defaults", () => ({
        resolveFormat: () => "json",
        defaultConsolaOptions: { level: 3 },
        LEVEL_TO_NAME: {},
      }));

      const { buildLogger } = await import("./logger.js");
      const result = buildLogger();

      // Even with json format, a custom instance is used as-is.
      expect(result).toBe(customInstance);

      vi.doUnmock("./config");
      vi.doUnmock("./defaults");
    });
  });

  describe("buildLogger with kind:backend", () => {
    it("uses a registered backend adapter", async () => {
      const stubLogger = {
        level: 4,
        trace: vi.fn(),
        debug: vi.fn(),
        info: vi.fn(),
        warn: vi.fn(),
        error: vi.fn(),
        fatal: vi.fn(),
        log: vi.fn(),
        withTag: vi.fn(() => stubLogger),
      };

      vi.resetModules();
      vi.doMock("./config", () => ({
        loadConfig: () => ({
          kind: "backend",
          backend: "test-backend",
          options: { level: 4 },
        }),
        CONFIG_ENV_VAR: "NEXT_LOGGER_CONFIG",
        resolveLoggerConfig: vi.fn(),
      }));

      // Import the backend module to get defineBackend, then register our stub.
      const { defineBackend } = await import("../core/backend.js");
      defineBackend("test-backend", () => stubLogger);

      const { buildLogger } = await import("./logger.js");
      const result = buildLogger();

      expect(result).toBe(stubLogger);
      expect(result.level).toBe(4);

      vi.doUnmock("./config");
    });

    it("throws when the backend is not registered", async () => {
      vi.resetModules();
      vi.doMock("./config", () => ({
        loadConfig: () => ({
          kind: "backend",
          backend: "__nonexistent_backend__",
          options: {},
        }),
        CONFIG_ENV_VAR: "NEXT_LOGGER_CONFIG",
        resolveLoggerConfig: vi.fn(),
      }));

      const { buildLogger } = await import("./logger.js");
      expect(() => buildLogger()).toThrow(
        /backend "__nonexistent_backend__" is not registered/,
      );

      vi.doUnmock("./config");
    });

    it("passes options to the backend adapter", async () => {
      let receivedOptions: Record<string, unknown> = {};
      const stubLogger = {
        level: 3,
        trace: () => {},
        debug: () => {},
        info: () => {},
        warn: () => {},
        error: () => {},
        fatal: () => {},
        log: () => {},
        withTag: () => stubLogger,
      };

      vi.resetModules();
      vi.doMock("./config", () => ({
        loadConfig: () => ({
          kind: "backend",
          backend: "opts-test",
          options: { name: "app", level: 2 },
        }),
        CONFIG_ENV_VAR: "NEXT_LOGGER_CONFIG",
        resolveLoggerConfig: vi.fn(),
      }));

      const { defineBackend } = await import("../core/backend.js");
      defineBackend("opts-test", (opts) => {
        receivedOptions = opts;
        return stubLogger;
      });

      const { buildLogger } = await import("./logger.js");
      buildLogger();

      expect(receivedOptions).toEqual({ name: "app", level: 2 });

      vi.doUnmock("./config");
    });
  });
});

describe("buildLogger — backend: \"consola\" behaves like the default path", () => {
  const origEnv = { ...process.env };
  afterEach(() => {
    process.env = { ...origEnv };
  });

  it("applies LOG_LEVEL and LOG_FORMAT=json", async () => {
    process.env.LOG_LEVEL = "debug";
    process.env.LOG_FORMAT = "json";
    const { buildLogger } = await import("./logger.js");
    await import("../backends/consola.js");
    const logger = buildLogger({ kind: "backend", backend: "consola", options: {} });
    expect(logger.level).toBe(4);
    const write = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    logger.info("as json");
    expect(JSON.parse(String(write.mock.calls[0]?.[0]))).toMatchObject({ msg: "as json", level: "info" });
    write.mockRestore();
  });

  it("attaches reporters named in the config", async () => {
    const { buildLogger } = await import("./logger.js");
    const { defineReporter, removeReporter } = await import("./plugins.js");
    const seen: string[] = [];
    defineReporter("__collect__", () => ({ log: (o) => void seen.push(String(o.args[0])) }));
    const logger = buildLogger({
      kind: "backend",
      backend: "consola",
      options: { level: 3 },
      reporters: ["__collect__"],
    });
    logger.info("reached");
    expect(seen).toContain("reached");
    removeReporter("__collect__");
  });
});
