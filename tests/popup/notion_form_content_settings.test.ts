import { describe, expect, it } from "vitest";
import {
  clipActionDescription,
  clipActionLabel,
} from "@/popup/panes/notion/notionFormContentSettings";

describe("clip action labels", () => {
  it("names the two methods for people", () => {
    expect(clipActionLabel("bookmark")).toBe("リンクのみ");
    expect(clipActionLabel("webpage-content")).toBe("Web ページ");
  });
});

describe("clipActionDescription", () => {
  it("says a link-only clip saves properties and no body whatever the form holds", () => {
    expect(clipActionDescription("bookmark", { pageContent: true })).toBe(
      "プロパティだけを保存します。本文は保存しません。"
    );
    expect(
      clipActionDescription("bookmark", {
        imageSource: "main-image",
        pageContent: false,
      })
    ).toBe("プロパティだけを保存します。本文は保存しません。");
  });

  it("says a web page clip with page content saves the body too", () => {
    expect(
      clipActionDescription("webpage-content", { pageContent: true })
    ).toBe("プロパティに加えて、ページの本文も保存します。");
  });

  it("names the configured image or blocks when the form does not save the body", () => {
    const expected =
      "プロパティと、フォームで設定した画像・ブロックを保存します。本文は保存しません。";
    expect(
      clipActionDescription("webpage-content", {
        imageSource: "main-image",
        pageContent: false,
      })
    ).toBe(expected);
    expect(
      clipActionDescription("webpage-content", {
        blocks: [{ position: "after", type: "divider" }],
        pageContent: false,
      })
    ).toBe(expected);
  });

  it("says a form with no body, image or block saves the same as link-only", () => {
    expect(
      clipActionDescription("webpage-content", { pageContent: false })
    ).toBe(
      "このフォームは本文を保存しない設定のため、「リンクのみ」と同じ内容を保存します。"
    );
  });
});
