import { describe, expect, it } from "vite-plus/test";
import { t } from "@/i18n";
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
import { clipActionLabel } from "@/popup/panes/notion/notionFormContentSettings";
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
    schemaVersion: 2,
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
});

describe("destination details", () => {
  it("leaves the detail empty when there is no resolved destination", () => {
    expect(destinationDetails(undefined)).toBe("");
  });

  it("omits names already visible in the destination label or detail", () => {
    const destination = {
      databaseId: DATABASE_ID,
      dataSourceId: DATA_SOURCE_ID,
      label: "資料",
    };

    expect(
      destinationDetails({
        ...destination,
        parentLabel: "編集部",
        sourceName: "資料",
      })
    ).toBe("編集部");
    expect(
      destinationDetails({
        ...destination,
        parentLabel: "編集部",
        sourceName: "編集部",
      })
    ).toBe("編集部");
  });

  it("hides zero counts in compact summaries while still counting configured fields", () => {
    const empty = createForm();
    const configured = createForm({
      defaults: [{ propertyId: "memo", type: "rich_text", value: "Notes" }],
    });

    expect(sharedDestinationDetail(empty, true)).not.toContain(
      t("notionPane.fieldCount", { count: 0 })
    );
    expect(sharedDestinationDetail(configured, true)).toContain(
      t("notionPane.fieldCount", { count: 1 })
    );
    expect(formMappingSummary(empty, true)).not.toContain(
      t("notionPane.fixedValues", { count: 0 })
    );
    expect(formMappingSummary(configured, true)).toContain(
      t("notionPane.fixedValues", { count: 1 })
    );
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

  it("omits only the repeated clip action below the shared destination detail", () => {
    const action = clipActionLabel(form.clipAction);
    const summary = formDestinationSummaryWithoutClipAction(
      destination,
      form,
      "比較"
    );
    const withAction = formDestinationSummary(destination, form, "比較");

    expect(summary).not.toContain(action);
    expect(summary).toContain(destination.sourceName);
    expect(summary).toContain("比較");
    expect(withAction.split(" · ")).toContain(action);
    expect(summary.split(" · ")).toEqual(
      withAction.split(" · ").filter((part) => part !== action)
    );
  });
});
