import { describe, expect, it } from "vite-plus/test";
import { deriveSecondaryText } from "@/content/overlay/overlayUtils";
import { t } from "@/i18n";

describe("deriveSecondaryText", () => {
  it("splits selection text and tokenHint from secondary text", () => {
    const tokenHint = t("background.runtime.tokenHint");
    const result = deriveSecondaryText(
      `選択範囲:\nサンプル本文\n\n${tokenHint}`
    );

    expect(result).toEqual({
      secondaryText: tokenHint,
      selectionText: "サンプル本文",
    });
  });

  it("returns only selectionText when tokenHint is not present", () => {
    const result = deriveSecondaryText("選択範囲:\nサンプル本文");

    expect(result).toEqual({
      secondaryText: "",
      selectionText: "サンプル本文",
    });
  });

  it("keeps ordinary supplementary text outside the selection quote", () => {
    const result = deriveSecondaryText("  追加の説明  ");
    expect(result).toEqual({
      secondaryText: "追加の説明",
      selectionText: "",
    });
  });
});
