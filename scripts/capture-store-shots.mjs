import { mkdir } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const STORYBOOK_URL = process.env.STORYBOOK_URL ?? "http://localhost:6006";
const OUTPUT_DIR = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "docs",
  "images"
);
const READY_TIMEOUT_MS = 15_000;
const SETTLE_MS = 500;

const POPUP_VIEWPORT = { height: 632, width: 832 };
const PAGE_VIEWPORT = { height: 800, width: 1280 };

const SHOTS = [
  {
    file: "notion-clip.png",
    id: "popup-panes-notion--clip-screen",
    ready: async (page) => {
      const title = page.getByRole("textbox", { name: "記事タイトル" });
      await title.waitFor({ timeout: READY_TIMEOUT_MS });
      await page.waitForFunction(
        () => document.activeElement?.tagName === "INPUT",
        undefined,
        { timeout: READY_TIMEOUT_MS }
      );
    },
    target: "#storybook-root .pane-surface",
    theme: "light",
    viewport: POPUP_VIEWPORT,
  },
  {
    file: "context-action-summary.png",
    id: "content-overlay-app-要約・プロンプト--ready",
    ready: async (page) => {
      await page
        .locator(".mbu-overlay-primary-text")
        .waitFor({ timeout: READY_TIMEOUT_MS });
    },
    theme: "light",
    viewport: PAGE_VIEWPORT,
  },
  {
    file: "calendar-registration-example.png",
    id: "content-overlay-app-カレンダー--calendar-ready",
    ready: async (page) => {
      await page
        .locator(".mbu-overlay-event-table")
        .waitFor({ timeout: READY_TIMEOUT_MS });
    },
    theme: "light",
    viewport: PAGE_VIEWPORT,
  },
  {
    file: "batch-search.png",
    id: "popup-panes-searchgroups--populated",
    ready: async (page) => {
      await page
        .getByTestId("reset-search-groups")
        .waitFor({ timeout: READY_TIMEOUT_MS });
    },
    target: "#storybook-root .pane-surface",
    theme: "light",
    viewport: POPUP_VIEWPORT,
  },
];

function storyUrl(shot) {
  const params = new URLSearchParams({
    globals: `theme:${shot.theme}`,
    id: shot.id,
    viewMode: "story",
  });
  return `${STORYBOOK_URL}/iframe.html?${params.toString()}`;
}

async function capture(browser, shot) {
  const context = await browser.newContext({
    colorScheme: shot.theme,
    deviceScaleFactor: 1,
    viewport: shot.viewport,
  });
  const page = await context.newPage();
  try {
    await page.goto(storyUrl(shot), { waitUntil: "load" });
    await shot.ready(page);
    await page.waitForTimeout(SETTLE_MS);
    const path = join(OUTPUT_DIR, shot.file);
    if (shot.target) {
      await page.locator(shot.target).screenshot({ path });
    } else {
      await page.screenshot({ path });
    }
    console.log(`saved ${path}`);
  } finally {
    await context.close();
  }
}

async function main() {
  await mkdir(OUTPUT_DIR, { recursive: true });
  const browser = await chromium.launch();
  try {
    await Promise.all(SHOTS.map((shot) => capture(browser, shot)));
  } finally {
    await browser.close();
  }
}

await main();
