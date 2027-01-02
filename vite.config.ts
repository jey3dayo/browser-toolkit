import path from "node:path";
import { fileURLToPath } from "node:url";
import { storybookTest } from "@storybook/addon-vitest/vitest-plugin";
import { defineConfig } from "vite-plus";
import { playwright } from "vite-plus/test/browser-playwright";
import { tomlAsText } from "./scripts/vite-plugin-toml-as-text.ts";

const dirname =
  typeof import.meta.dirname === "undefined"
    ? path.dirname(fileURLToPath(import.meta.url))
    : import.meta.dirname;
const alias = { "@": path.join(dirname, "src") };

export default defineConfig({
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
