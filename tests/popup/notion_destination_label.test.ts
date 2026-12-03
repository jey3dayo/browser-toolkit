import { describe, expect, it } from "vitest";
import {
  assignedFieldCount,
  destinationDetails,
  displayDestinationLabel,
  formDestinationSummary,
  formDestinationSummaryWithoutClipAction,
  formMappingSummary,
  formsSharingDestination,
  sharedDestinationDetail,
} from "@/popup/panes/notion/destinationLabel";
import type { NotionForm } from "@/schemas/notion";

const DATABASE_ID = "00000000-0000-4000-8000-000000000001";
const DATA_SOURCE_ID = "00000000-0000-4000-8000-000000001234";

function createForm(overrides: Partial<NotionForm> = {}): NotionForm {
  return {
    clipAction: "bookmark",
    databaseId: DATABASE_ID,
    dataSourceId: DATA_SOURCE_ID,
    defaults: [],
    detectExistingPages: false,
    id: "10000000-0000-4000-8000-000000000001",
    revision: 1,
    schemaVersion: 1,
    ...overrides,
  };
}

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

describe("forms sharing a destination", () => {
  const first = createForm({ id: "10000000-0000-4000-8000-000000000001" });
  const second = createForm({ id: "10000000-0000-4000-8000-000000000002" });
  const other = createForm({
    dataSourceId: "00000000-0000-4000-8000-000000009999",
    id: "10000000-0000-4000-8000-000000000003",
  });

  it("includes every form that points at the same database and data source", () => {
    expect(formsSharingDestination([first, second, other])).toEqual(
      new Set([first.id, second.id])
    );
  });

  it("does not treat a different data source in the same database as shared", () => {
    expect(formsSharingDestination([first, other])).toEqual(new Set());
  });

  it.each([[[]], [[first]]])("is empty for %j", (forms) => {
    expect(formsSharingDestination(forms)).toEqual(new Set());
  });
});

describe("assigned field count", () => {
  it("counts a column present in both defaults and fieldSources once", () => {
    const form = createForm({
      defaults: [{ propertyId: "memo", type: "rich_text", value: "Notes" }],
      fieldSources: [
        { propertyId: "memo", source: "fixed", type: "rich_text" },
        { propertyId: "published", source: "publication-date", type: "date" },
      ],
    });
    expect(assignedFieldCount(form)).toBe(2);
  });

  it("ignores title columns and the URL column", () => {
    const form = createForm({
      defaults: [
        { propertyId: "title", type: "title", value: "Clip" },
        { propertyId: "memo", type: "rich_text", value: "Notes" },
      ],
      fieldSources: [
        { propertyId: "title", source: "fixed", type: "title" },
        { propertyId: "published", source: "publication-date", type: "date" },
      ],
      urlPropertyId: "source",
    });
    expect(assignedFieldCount(form)).toBe(2);
  });

  it("counts defaults when the form has no fieldSources", () => {
    const form = createForm({
      defaults: [
        { propertyId: "memo", type: "rich_text", value: "Notes" },
        { propertyId: "pinned", type: "checkbox", value: true },
      ],
    });
    expect(assignedFieldCount(form)).toBe(2);
  });
});

describe("shared destination detail", () => {
  it("joins the clip action name and the field count for a web page clip", () => {
    const form = createForm({
      clipAction: "webpage-content",
      defaults: [
        { propertyId: "a", type: "rich_text", value: "A" },
        { propertyId: "b", type: "rich_text", value: "B" },
      ],
      fieldSources: [
        { propertyId: "b", source: "fixed", type: "rich_text" },
        { propertyId: "c", source: "publication-date", type: "date" },
        { propertyId: "d", source: "publication-date", type: "date" },
        { propertyId: "e", source: "publication-date", type: "date" },
      ],
    });
    expect(sharedDestinationDetail(form)).toBe("Web ページ · フィールド 5 件");
  });

  it("names the bookmark action", () => {
    expect(sharedDestinationDetail(createForm())).toBe(
      "リンクのみ · フィールド 0 件"
    );
  });
});

describe("form summaries", () => {
  const destination = {
    databaseId: DATABASE_ID,
    dataSourceId: DATA_SOURCE_ID,
    label: "資料",
    sourceName: "記事",
  };
  const form = createForm({
    defaults: [{ propertyId: "memo", type: "rich_text", value: "Notes" }],
  });

  it("keeps the clip action name at the head of the mapping summary", () => {
    expect(formMappingSummary(form)).toBe(
      "リンクのみ · タイトルに元 URL · 固定値 1 件"
    );
  });

  it("counts the columns chosen at save time only when there are some", () => {
    expect(formMappingSummary(form)).not.toContain("保存時に選択");
    const choosing = createForm({
      ...form,
      fieldSources: [
        { propertyId: "rank", source: "at-save", type: "select" },
        { propertyId: "tags", source: "at-save", type: "multi_select" },
        { propertyId: "memo", source: "fixed", type: "rich_text" },
      ],
    });
    expect(formMappingSummary(choosing)).toBe(
      "リンクのみ · タイトルに元 URL · 固定値 1 件 · 保存時に選択 2 件"
    );
  });

  it("keeps the full summary for a form that does not share its destination", () => {
    expect(formDestinationSummary(destination, form, "比較")).toBe(
      "記事 · リンクのみ · タイトルに元 URL · 固定値 1 件 · 比較"
    );
  });

  it("drops only the clip action name below the shared destination detail", () => {
    expect(
      formDestinationSummaryWithoutClipAction(destination, form, "比較")
    ).toBe("記事 · タイトルに元 URL · 固定値 1 件 · 比較");
  });
});
