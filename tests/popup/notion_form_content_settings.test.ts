import { describe, expect, it } from "vitest";
import {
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

describe("initialFormSettings", () => {
  const stored: NotionForm = {
    clipAction: "bookmark",
    databaseId: "00000000-0000-4000-8000-000000000001",
    dataSourceId: "00000000-0000-4000-8000-000000000002",
    defaults: [],
    detectExistingPages: false,
    id: "00000000-0000-4000-8000-000000000003",
    revision: 1,
    schemaVersion: 2,
  };

  it("starts a new form on Save Webpage with the body, the main image, the main image cover and detection on", () => {
    expect(initialFormSettings()).toEqual({
      clipAction: "webpage-content",
      content: { imageSource: "main-image" },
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

  it("gives a saved form its stored settings, with no content when it never stored any", () => {
    expect(initialFormSettings(stored)).toEqual({
      clipAction: "bookmark",
      content: {},
      detectExistingPages: false,
    });
    expect(
      initialFormSettings({
        ...stored,
        clipAction: "webpage-content",
        content: { imageSource: "site-icon" },
        detectExistingPages: true,
      })
    ).toEqual({
      clipAction: "webpage-content",
      content: { imageSource: "site-icon" },
      detectExistingPages: true,
    });
  });
});
