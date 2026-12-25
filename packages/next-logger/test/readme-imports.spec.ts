import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Every `import { … } from "@vsfedorenko/next-logger…"` in the READMEs must
 * name a subpath in the package's `exports` map and values that the entry
 * really exports — so a renamed or removed export can't leave the docs
 * pointing at nothing.
 */

const ROOT = join(__dirname, "..", "..", "..");
const PKG = JSON.parse(readFileSync(join(__dirname, "..", "package.json"), "utf8")) as {
  name: string;
  exports: Record<string, { default?: string; require?: string }>;
};
const IMPORT = /import\s+(type\s+)?\{([^}]+)\}\s+from\s+"(@vsfedorenko\/next-logger(?:\/[\w/-]+)?)"/g;

interface DocImport {
  file: string;
  specifier: string;
  names: string[];
}

function docImports(): DocImport[] {
  const found: DocImport[] = [];
  for (const file of ["README.md", "README.ru.md", "README.zh.md", "docs/MIGRATION-1.0.md"]) {
    const text = readFileSync(join(ROOT, file), "utf8");
    for (const match of text.matchAll(IMPORT)) {
      if (match[1]) continue; // type-only imports have no runtime value to check
      const names = match[2]!
        .split(",")
        .map((part) => part.trim())
        .filter((part) => part !== "" && !part.startsWith("type "))
        .map((part) => part.split(/\s+as\s+/)[0]!.trim());
      found.push({ file, specifier: match[3]!, names });
    }
  }
  return found;
}

function sourceFor(specifier: string): string {
  const subpath = `.${specifier.slice(PKG.name.length)}`;
  const entry = PKG.exports[subpath];
  if (!entry) throw new Error(`${specifier} is not in the package exports map`);
  const dist = entry.default ?? entry.require!;
  return join(__dirname, "..", dist.replace(/^\.\/dist\//, "src/").replace(/\.js$/, ".ts"));
}

const imports = docImports();

describe("README imports", () => {
  it("finds the documented imports", () => {
    expect(imports.length).toBeGreaterThan(20);
  });

  it.each(imports.map((entry) => [`${entry.file}: ${entry.specifier} { ${entry.names.join(", ")} }`, entry] as const))(
    "%s",
    async (_label, entry) => {
      const mod = (await import(sourceFor(entry.specifier))) as Record<string, unknown>;
      for (const name of entry.names) {
        expect(mod[name], `${name} from ${entry.specifier}`).toBeDefined();
      }
    },
  );
});
