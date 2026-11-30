import { describe, expect, it } from "vitest";
import { readDestinationName } from "@/popup/panes/notion/destinationLabel";

const DATA_SOURCE_ID = "00000000-0000-4000-8000-000000001234";

describe("saved Notion destination labels", () => {
  it.each([
    { dataSourceId: DATA_SOURCE_ID, label: "20261130", name: "20261130" },
    {
      dataSourceId: DATA_SOURCE_ID,
      label: "Web Clips (20261130)",
      name: "Web Clips (20261130)",
    },
    {
      dataSourceId: "00000000-0000-4000-8000-000012345678",
      label: "Web Clips\nArchive (12345678)",
      name: "Web Clips\nArchive",
    },
    {
      dataSourceId: DATA_SOURCE_ID,
      label: "Web Clips (00000000-0000-4000-8000-000000001234)",
      name: "Web Clips",
    },
  ])(
    "reads $label with its saved data source identity",
    ({ dataSourceId, label, name }) => {
      expect(readDestinationName(label, dataSourceId)).toBe(name);
    }
  );

  it.each([
    {
      dataSourceId: DATA_SOURCE_ID,
      label: "00000000-0000-4000-8000-000000001234",
    },
    { dataSourceId: DATA_SOURCE_ID, label: "00001234" },
  ])("hides a saved raw data source identity", ({ dataSourceId, label }) => {
    expect(readDestinationName(label, dataSourceId)).toBeUndefined();
  });
});
