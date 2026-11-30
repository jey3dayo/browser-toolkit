import { describe, expect, it } from "vitest";
import {
  destinationDetails,
  displayDestinationLabel,
} from "@/popup/panes/notion/destinationLabel";

describe("live Notion destination labels", () => {
  it.each(["20261130", "Web Clips (20261130)", "Web Clips\nArchive"])(
    "displays the Notion title %s as returned",
    (label) => {
      expect(displayDestinationLabel(label)).toBe(label);
    }
  );

  it.each([undefined, "", "  "])(
    "uses a generic label when the title is unavailable (%s)",
    (label) => {
      expect(displayDestinationLabel(label)).toBe("名称不明の保存先");
    }
  );

  it("keeps the source and parent as supplemental details", () => {
    const option = {
      databaseId: "00000000-0000-4000-8000-000000000001",
      dataSourceId: "00000000-0000-4000-8000-000000001234",
      label: "資料",
      parentLabel: "編集部",
      sourceName: "記事",
    };
    expect(destinationDetails(option)).toBe("記事 · 編集部");
  });
});
