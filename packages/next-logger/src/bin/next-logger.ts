#!/usr/bin/env node
/**
 * The `next-logger` command.
 *
 * ```sh
 * next start | npx next-logger pretty
 * LOG_FORMAT=json node server.js 2>&1 | npx next-logger pretty --level warn
 * ```
 */

import { parseLevel } from "../core/levels.js";
import { prettyStream, type PrettyOptions } from "../cli/pretty.js";

const USAGE = `Usage: next-logger pretty [options]

Reads JSON log lines (next-logger, pino or winston) from stdin and prints
them in a readable form. Other lines pass through unchanged.

Options:
  --level <level>  show this level and more severe (error, warn, info, debug, trace or 0-5)
  --tag <tag>      show only entries with this tag
  --no-time        don't print timestamps
  --color          force colours
  --no-color       disable colours (NO_COLOR is honoured too)
  -h, --help       show this help
  -v, --version    show the version
`;

/** What the command reads from and writes to (injectable for tests). */
export interface CliIo {
  stdin: AsyncIterable<string | Uint8Array>;
  stdout: { write(chunk: string): unknown; isTTY?: boolean };
  stderr: { write(chunk: string): unknown };
  env: Record<string, string | undefined>;
}

function defaultColor(io: CliIo): boolean {
  if (io.env.NO_COLOR !== undefined && io.env.NO_COLOR !== "") return false;
  const force = io.env.FORCE_COLOR;
  if (force !== undefined) return force !== "0" && force !== "false";
  return io.stdout.isTTY === true;
}

function version(): string {
  try {
    return (require("../../package.json") as { version: string }).version;
  } catch {
    return "unknown";
  }
}

/** Runs the command and resolves with its exit code. */
export async function main(argv: readonly string[], io: CliIo): Promise<number> {
  const args = [...argv];
  if (args[0] === "pretty") args.shift();
  const options: PrettyOptions = { color: defaultColor(io) };

  while (args.length > 0) {
    const arg = args.shift() as string;
    const [flag, inlineValue] = arg.startsWith("--") && arg.includes("=") ? [arg.slice(0, arg.indexOf("=")), arg.slice(arg.indexOf("=") + 1)] : [arg, undefined];
    const value = () => inlineValue ?? args.shift();
    switch (flag) {
      case "-h":
      case "--help":
        io.stdout.write(USAGE);
        return 0;
      case "-v":
      case "--version":
        io.stdout.write(`${version()}\n`);
        return 0;
      case "--level": {
        const raw = value();
        const level = parseLevel(raw);
        if (level === undefined) {
          io.stderr.write(`next-logger: unknown level "${raw ?? ""}"\n\n${USAGE}`);
          return 2;
        }
        options.level = level;
        break;
      }
      case "--tag": {
        const raw = value();
        if (raw === undefined) {
          io.stderr.write(`next-logger: --tag needs a value\n\n${USAGE}`);
          return 2;
        }
        options.tag = raw;
        break;
      }
      case "--no-time":
        options.time = false;
        break;
      case "--color":
        options.color = true;
        break;
      case "--no-color":
        options.color = false;
        break;
      default:
        io.stderr.write(`next-logger: unknown argument "${arg}"\n\n${USAGE}`);
        return 2;
    }
  }

  await prettyStream(io.stdin, io.stdout, options);
  return 0;
}

/* istanbul ignore next -- entry point */
if (require.main === module) {
  // A closed pipe (`| head`) ends the command quietly.
  process.stdout.on("error", (error: NodeJS.ErrnoException) => {
    if (error.code === "EPIPE") process.exit(0);
    throw error;
  });
  main(process.argv.slice(2), { stdin: process.stdin, stdout: process.stdout, stderr: process.stderr, env: process.env }).then(
    (code) => {
      process.exitCode = code;
    },
    (error: unknown) => {
      process.stderr.write(`next-logger: ${error instanceof Error ? error.message : String(error)}\n`);
      process.exitCode = 1;
    },
  );
}
