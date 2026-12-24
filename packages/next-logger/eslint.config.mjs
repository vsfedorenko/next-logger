import js from "@eslint/js";
import tseslint from "typescript-eslint";
import globals from "globals";

export default tseslint.config(
  {
    ignores: [
      "dist/**",
      "node_modules/**",
      "coverage/**",
      "e2e/**",
      "vitest.e2e.config.mts",
      "**/*.d.ts",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: {
      globals: {
        ...globals.node,
      },
    },
    rules: {
      "@typescript-eslint/no-explicit-any": "off",
      "@typescript-eslint/no-require-imports": "off",
      "@typescript-eslint/no-unused-vars": [
        "warn",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
      "no-control-regex": "off",
    },
  },
  // Layering (see CONTRIBUTING.md): a module imports only from its own layer
  // and the layers below it.
  layer(["src/core/**"], ["reporters", "patches", "features", "viewer", "backends", "config"]),
  layer(["src/reporters/**", "src/patches/**", "src/features/**", "src/viewer/**"], ["backends", "config"]),
  layer(["src/backends/**"], ["config", "patches", "features", "viewer"]),
  layer(["src/config/**"], ["patches", "features", "viewer"]),
  // The CLI only reads log lines: core helpers, nothing that patches or logs.
  layer(["src/cli/**", "src/bin/**"], ["reporters", "patches", "features", "viewer", "backends", "config"]),
);

function layer(files, forbidden) {
  return {
    files,
    ignores: ["**/*.spec.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: [
                ...forbidden.map((dir) => `../${dir}/*`),
                "../index.js",
                "../init.js",
                "../browser.js",
                "../log-viewer.js",
              ],
              message: "Layer violation — see the layering rules in CONTRIBUTING.md.",
            },
          ],
        },
      ],
    },
  };
}
