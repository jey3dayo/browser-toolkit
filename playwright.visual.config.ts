import { defineConfig } from "@playwright/test";

const baseURL = "http://127.0.0.1:46173";

export default defineConfig({
  expect: {
    toHaveScreenshot: { fullPage: true, maxDiffPixelRatio: 0.01 },
  },
  outputDir: "test-results/visual",
  snapshotPathTemplate: "__snapshots__/{arg}{ext}",
  testDir: "./tests/visual",
  updateSnapshots: "none",
  use: { baseURL },
  webServer: {
    command:
      "vite preview --outDir storybook-static --host 127.0.0.1 --port 46173 --strictPort",
    url: `${baseURL}/index.json`,
  },
  workers: 1,
});
