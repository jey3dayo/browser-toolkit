import { expect, it } from "vite-plus/test";
import { t } from "@/i18n";

it("preserves URL and comparison characters in selected text", () => {
  const text = "https://example.com/path < limit";
  expect(t("background.contextActions.selectionPrefix", { text })).toContain(
    text
  );
});
