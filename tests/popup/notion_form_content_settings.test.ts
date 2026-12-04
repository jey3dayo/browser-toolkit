import { describe, expect, it } from "vitest";
import {
  clipActionDescription,
  clipActionLabel,
  initialFormSettings,
} from "@/popup/panes/notion/notionFormContentSettings";
import type { NotionForm } from "@/schemas/notion";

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

describe("initialFormSettings", () => {
  const stored: NotionForm = {
    clipAction: "bookmark",
    databaseId: "00000000-0000-4000-8000-000000000001",
    dataSourceId: "00000000-0000-4000-8000-000000000002",
    defaults: [],
    detectExistingPages: false,
    id: "00000000-0000-4000-8000-000000000003",
    revision: 1,
    schemaVersion: 1,
  };

  it("starts a new form on Save Webpage with the body, the main image, the main image cover and detection on", () => {
    expect(initialFormSettings()).toEqual({
      clipAction: "webpage-content",
      content: { imageSource: "main-image", pageContent: true },
      coverSource: "main-image",
      detectExistingPages: true,
    });
  });

  it("gives a saved form its stored cover, and no cover when it stored none", () => {
    expect(initialFormSettings(stored).coverSource).toBeUndefined();
    expect(
      initialFormSettings({ ...stored, coverSource: "site-icon" }).coverSource
    ).toBe("site-icon");
  });

  it("gives a saved form its stored settings, with the body kept when it never stored content", () => {
    expect(initialFormSettings(stored)).toEqual({
      clipAction: "bookmark",
      content: { pageContent: true },
      detectExistingPages: false,
    });
    expect(
      initialFormSettings({
        ...stored,
        clipAction: "webpage-content",
        content: { imageSource: "site-icon", pageContent: false },
        detectExistingPages: true,
      })
    ).toEqual({
      clipAction: "webpage-content",
      content: { imageSource: "site-icon", pageContent: false },
      detectExistingPages: true,
    });
  });
});
