import { describe, expect, it } from "vite-plus/test";
import { initialFormSettings } from "@/popup/panes/notion/notionFormContentSettings";
import type { NotionForm } from "@/schemas/notion";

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
