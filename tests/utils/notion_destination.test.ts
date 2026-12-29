import { safeParse } from "valibot";
import { describe, expect, it } from "vite-plus/test";
import { NotionDatabaseUrlSchema } from "@/schemas/notion";
import {
  notionDatabaseUrl,
  notionDestinationDetails,
  notionDestinationKey,
} from "@/utils/notion_destination";

const destination = {
  databaseId: "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d",
  dataSourceId: "11111111-2222-4333-8444-555555555555",
};

describe("notionDatabaseUrl", () => {
  it("解決済みの URL があればそれを使う", () => {
    expect(
      notionDatabaseUrl({
        ...destination,
        url: "https://app.notion.com/p/web-clips",
      })
    ).toBe("https://app.notion.com/p/web-clips");
  });

  it("URL が無いときは親データベースの id から組み立て、data source の id は使わない", () => {
    const url = notionDatabaseUrl(destination);
    expect(url).toBe("https://www.notion.so/0a1b2c3d4e5f4a6b8c7d9e0f1a2b3c4d");
    expect(safeParse(NotionDatabaseUrlSchema, url).success).toBe(true);
  });
});

describe("Notion destination labels", () => {
  it("suppresses a source label that differs from the destination only in whitespace", () => {
    expect(
      notionDestinationDetails("Team Wiki", " Team\nWiki ", "Operations")
    ).toBe("Operations");
  });

  it("identifies visually equivalent destinations without collapsing distinct details", () => {
    const key = notionDestinationKey("Team Wiki", "Project Documents");
    expect(notionDestinationKey(" Team\nWiki ", "Project\tDocuments")).toBe(
      key
    );
    expect(notionDestinationKey("Team Wiki", "Archive")).not.toBe(key);
  });
});
