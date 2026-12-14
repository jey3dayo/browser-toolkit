import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { object, parse, record, string } from "valibot";

declare global {
  interface Window {
    __STORYBOOK_PREVIEW__?: { currentRender?: { phase: string } };
  }
}

const nonEmptyValue = /.+/;

const index = parse(
  object({
    entries: record(string(), object({ id: string(), type: string() })),
  }),
  JSON.parse(readFileSync("storybook-static/index.json", "utf8"))
);

for (const { id, type } of Object.values(index.entries)) {
  if (type !== "story") {
    continue;
  }
  test(id, async ({ page }) => {
    await page.goto(`/iframe.html?id=${encodeURIComponent(id)}&viewMode=story`);
    await page.waitForFunction(
      () => window.__STORYBOOK_PREVIEW__?.currentRender?.phase === "finished"
    );
    await expect(
      page.locator(".sb-show-main #storybook-root .mbu-surface").first()
    ).toBeVisible();
    await page.waitForLoadState("networkidle");
    const stylesheets = page.locator('link[rel~="stylesheet"]');
    await expect
      .poll(() =>
        stylesheets.evaluateAll((links) => {
          function loaded(sheet: CSSStyleSheet | null): boolean {
            return (
              sheet !== null &&
              Array.from(sheet.cssRules).every(
                (rule) =>
                  !(rule instanceof CSSImportRule) || loaded(rule.styleSheet)
              )
            );
          }
          return links.every(
            (link) => link instanceof HTMLLinkElement && loaded(link.sheet)
          );
        })
      )
      .toBe(true);
    if (await page.locator("#mbu-ui-token-semantic").count()) {
      await expect(page.locator("body")).toHaveCSS(
        "--color-surface",
        nonEmptyValue
      );
    }
    const capture = async (colorScheme: "light" | "dark") => {
      await page.emulateMedia({ colorScheme });
      await page.evaluate(async (theme) => {
        document.documentElement.dataset.theme = theme;
        await document.fonts.ready;
      }, colorScheme);
      await expect.soft(page).toHaveScreenshot([`${id}-${colorScheme}.png`]);
    };
    await capture("light");
    await capture("dark");
  });
}
