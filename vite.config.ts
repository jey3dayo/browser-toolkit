import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { storybookTest } from "@storybook/addon-vitest/vitest-plugin";
import { defineConfig, type Plugin } from "vite-plus";
import { playwright } from "vite-plus/test/browser-playwright";

const dirname =
  typeof import.meta.dirname === "undefined"
    ? path.dirname(fileURLToPath(import.meta.url))
    : import.meta.dirname;
const alias = { "@": path.join(dirname, "src") };

const tomlAsText = (): Plugin => ({
  enforce: "pre",
  load(id: string) {
    if (!id.endsWith(".toml")) {
      return null;
    }
    const code = fs.readFileSync(id, "utf8");
    return {
      code: `export default ${JSON.stringify(code)};`,
      map: null,
    };
  },
  name: "toml-as-text",
});

export default defineConfig({
  fmt: {
    arrowParens: "always",
    bracketSpacing: true,
    endOfLine: "lf",
    ignorePatterns: [
      "**/*.toml",
      "plans/**",
      "docs/**",
      "tests/e2e/fixtures/**",
    ],
    jsxSingleQuote: false,
    printWidth: 80,
    quoteProps: "as-needed",
    semi: true,
    singleAttributePerLine: false,
    singleQuote: false,
    tabWidth: 2,
    trailingComma: "es5",
    useTabs: false,
  },
  lint: {
    rules: {
      "vite-plus/prefer-vite-plus-imports": "error",
      "vite-plus/vitest-matcher-types": "error",
    },
    jsPlugins: [{ name: "vite-plus", specifier: "vite-plus/oxlint-plugin" }],
    options: { typeAware: true, typeCheck: false },
  },
  plugins: [tomlAsText()],
  resolve: {
    alias,
  },
  test: {
    projects: [
      {
        test: {
          clearMocks: true,
          environment: "node",
          exclude: [
            "tests/**/*.dom.test.ts",
            "tests/**/*.dom.test.tsx",
            "src/**/*.stories.*",
          ],
          include: ["tests/**/*.test.ts", "tests/**/*.test.tsx"],
          name: "node",
        },
      },
      {
        test: {
          clearMocks: true,
          environment: "jsdom",
          include: ["tests/**/*.dom.test.ts", "tests/**/*.dom.test.tsx"],
          name: "dom",
          setupFiles: ["tests/setup.ts"],
        },
      },
      {
        plugins: [
          storybookTest({
            configDir: path.join(dirname, ".storybook"),
            storybookScript: "pnpm storybook --no-open --port 6006",
          }),
        ],
        test: {
          browser: {
            enabled: true,
            headless: true,
            instances: [{ browser: "chromium" }],
            provider: playwright({}),
          },
          name: "storybook",
        },
      },
    ],
  },
});
