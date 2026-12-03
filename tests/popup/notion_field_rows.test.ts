import { describe, expect, it } from "vitest";
import {
  acceptsCreatedOption,
  addFieldAssignment,
  type FieldAssignment,
  fixedSourcesForEmptyRows,
  materializeFieldSettings,
  removeFieldAssignment,
  replaceFieldAssignment,
  sameFieldSettings,
  setFieldFlag,
  splitFieldProperties,
  unassignedRecommendedSources,
} from "@/popup/panes/notion/notionFieldRows";
import type { NotionProperty } from "@/schemas/notion";
import { orderNotionProperties } from "@/utils/notion_field_settings";

const title: NotionProperty = { id: "title", name: "Name", type: "title" };
const sourceUrl: NotionProperty = { id: "src", name: "Source", type: "url" };
const memo: NotionProperty = { id: "memo", name: "Memo", type: "rich_text" };
const note: NotionProperty = { id: "note", name: "Note", type: "rich_text" };
const link: NotionProperty = { id: "link", name: "Link", type: "url" };
const day: NotionProperty = { id: "day", name: "Day", type: "date" };
const pinned: NotionProperty = { id: "pin", name: "Pinned", type: "checkbox" };
const flag: NotionProperty = { id: "flag", name: "Flag", type: "checkbox" };
const status: NotionProperty = {
  id: "status",
  name: "Status",
  options: [{ id: "inbox", name: "Inbox" }],
  type: "status",
};
const category: NotionProperty = {
  id: "category",
  name: "Category",
  options: [{ id: "news", name: "News" }],
  type: "select",
};
const tags: NotionProperty = {
  id: "tags",
  name: "Tags",
  options: [{ id: "a", name: "A" }],
  type: "multi_select",
};

const empty: FieldAssignment = {
  fieldSettings: [],
  fieldSources: [],
  values: [],
};

const ids = (rows: readonly { id: string }[]) => rows.map(({ id }) => id);

describe("splitFieldProperties", () => {
  const properties = [title, sourceUrl, memo, day, status, pinned];

  it("lists assigned columns in the clip order and leaves the rest unassigned", () => {
    const { rows, unassigned } = splitFieldProperties({
      fieldSettings: [{ propertyId: "status" }, { propertyId: "memo" }],
      fieldSources: [{ propertyId: "day", source: "none", type: "date" }],
      properties,
      urlPropertyId: "src",
      values: [
        { propertyId: "memo", type: "rich_text", value: "x" },
        { propertyId: "status", type: "status", value: "inbox" },
      ],
    });
    expect(ids(rows)).toEqual(["status", "memo", "day"]);
    expect(ids(unassigned)).toEqual(["pin"]);
  });

  it("never lists the title column or the assigned URL column", () => {
    const { rows, unassigned } = splitFieldProperties({
      fieldSettings: [],
      fieldSources: [],
      properties,
      urlPropertyId: "src",
      values: [],
    });
    expect(rows).toEqual([]);
    expect(ids(unassigned)).toEqual(["memo", "day", "status", "pin"]);
  });
});

describe("setFieldFlag", () => {
  it("keeps the displayed order when only a later column is made required", () => {
    const rowIds = ["a", "b", "c"];
    const next = setFieldFlag(rowIds, [], "c", "required", true);
    expect(next).toEqual([
      { propertyId: "a" },
      { propertyId: "b" },
      { propertyId: "c", required: true },
    ]);
    const rows = rowIds.map((id) => ({ id }));
    expect(ids(orderNotionProperties(rows, next))).toEqual(rowIds);
  });

  it("removes the key instead of writing false", () => {
    const next = setFieldFlag(
      ["a"],
      [{ hidden: true, propertyId: "a", required: true }],
      "a",
      "required",
      false
    );
    expect(next).toEqual([{ hidden: true, propertyId: "a" }]);
    expect(JSON.stringify(next)).not.toContain("false");
  });

  it("sets hidden independently of required", () => {
    expect(
      setFieldFlag(
        ["a"],
        [{ propertyId: "a", required: true }],
        "a",
        "hidden",
        true
      )
    ).toEqual([{ hidden: true, propertyId: "a", required: true }]);
  });
});

describe("materializeFieldSettings", () => {
  it("follows the given order and keeps each column's flags", () => {
    expect(
      materializeFieldSettings(
        ["c", "a", "b"],
        [
          { propertyId: "a", required: true },
          { hidden: true, propertyId: "c" },
        ]
      )
    ).toEqual([
      { hidden: true, propertyId: "c" },
      { propertyId: "a", required: true },
      { propertyId: "b" },
    ]);
  });
});

describe("sameFieldSettings", () => {
  const rows = [{ id: "a" }, { id: "b" }, { id: "c" }];

  it("treats a materialised copy of the displayed order as unchanged", () => {
    expect(
      sameFieldSettings(rows, [], materializeFieldSettings(["a", "b", "c"], []))
    ).toBe(true);
  });

  it("detects a flag change and an order change", () => {
    expect(
      sameFieldSettings(
        rows,
        [],
        setFieldFlag(["a", "b", "c"], [], "b", "hidden", true)
      )
    ).toBe(false);
    expect(
      sameFieldSettings(rows, [], materializeFieldSettings(["b", "a", "c"], []))
    ).toBe(false);
  });

  it("ignores settings for columns that are not displayed", () => {
    expect(
      sameFieldSettings(rows, [{ propertyId: "gone", required: true }], [])
    ).toBe(true);
  });
});

describe("addFieldAssignment", () => {
  it("appends the column last without changing the displayed order", () => {
    const next = addFieldAssignment(
      {
        ...empty,
        fieldSettings: [{ propertyId: "b" }],
        fieldSources: [{ propertyId: "a", source: "none", type: "date" }],
      },
      ["b", "a"],
      memo
    );
    expect(next.fieldSettings.map(({ propertyId }) => propertyId)).toEqual([
      "b",
      "a",
      "memo",
    ]);
    expect(next.fieldSources).toContainEqual({
      propertyId: "memo",
      source: "none",
      type: "rich_text",
    });
    expect(next.values).toEqual([]);
  });
});

describe("removeFieldAssignment", () => {
  it("drops the source, the value and the setting of the column", () => {
    const next = removeFieldAssignment(
      {
        fieldSettings: [
          { propertyId: "pin", required: true },
          { propertyId: "memo" },
        ],
        fieldSources: [
          { propertyId: "pin", source: "fixed", type: "checkbox" },
          { propertyId: "memo", source: "none", type: "rich_text" },
        ],
        values: [{ propertyId: "pin", type: "checkbox", value: true }],
      },
      "pin"
    );
    expect(next).toEqual({
      fieldSettings: [{ propertyId: "memo" }],
      fieldSources: [{ propertyId: "memo", source: "none", type: "rich_text" }],
      values: [],
    });
  });
});

describe("replaceFieldAssignment", () => {
  it("keeps the position, flags, source and value for a column of the same type", () => {
    const next = replaceFieldAssignment(
      {
        fieldSettings: [
          { propertyId: "day" },
          { hidden: true, propertyId: "memo", required: true },
        ],
        fieldSources: [
          { propertyId: "memo", source: "page-title", type: "rich_text" },
        ],
        values: [{ propertyId: "memo", type: "rich_text", value: "予備" }],
      },
      ["day", "memo"],
      memo,
      note
    );
    expect(next.fieldSettings).toEqual([
      { propertyId: "day" },
      { hidden: true, propertyId: "note", required: true },
    ]);
    expect(next.fieldSources).toEqual([
      { propertyId: "note", source: "page-title", type: "rich_text" },
    ]);
    expect(next.values).toEqual([
      { propertyId: "note", type: "rich_text", value: "予備" },
    ]);
  });

  it("keeps a fixed value when a legacy row without a source moves to the same type", () => {
    const next = replaceFieldAssignment(
      {
        ...empty,
        values: [{ propertyId: "src2", type: "url", value: "https://a.test" }],
      },
      ["src2"],
      { id: "src2", name: "Src2", type: "url" },
      link
    );
    expect(next.fieldSources).toEqual([
      { propertyId: "link", source: "fixed", type: "url" },
    ]);
    expect(next.values).toEqual([
      { propertyId: "link", type: "url", value: "https://a.test" },
    ]);
  });

  it("drops a select value because choice ids differ per column", () => {
    const other: NotionProperty = {
      id: "category2",
      name: "Category 2",
      options: [{ id: "x", name: "X" }],
      type: "select",
    };
    const next = replaceFieldAssignment(
      {
        ...empty,
        fieldSources: [
          { propertyId: "category", source: "fixed", type: "select" },
        ],
        values: [{ propertyId: "category", type: "select", value: "news" }],
      },
      ["category"],
      category,
      other
    );
    expect(next.values).toEqual([]);
    expect(next.fieldSources).toEqual([
      { propertyId: "category2", source: "fixed", type: "select" },
    ]);
  });

  it("drops status and multi-select values as well", () => {
    for (const [from, to] of [
      [status, { ...status, id: "status2" }],
      [tags, { ...tags, id: "tags2" }],
    ] satisfies [NotionProperty, NotionProperty][]) {
      const value = from.type === "multi_select" ? ["a"] : "inbox";
      const next = replaceFieldAssignment(
        {
          ...empty,
          fieldSources: [
            { propertyId: from.id, source: "fixed", type: from.type },
          ],
          values: [
            from.type === "multi_select"
              ? { propertyId: from.id, type: "multi_select", value: ["a"] }
              : { propertyId: from.id, type: "status", value: String(value) },
          ],
        },
        [from.id],
        from,
        to
      );
      expect(next.values).toEqual([]);
    }
  });

  it("falls back to no initial value when the source is not available for the new type", () => {
    const next = replaceFieldAssignment(
      {
        ...empty,
        fieldSources: [
          { propertyId: "memo", source: "author", type: "rich_text" },
        ],
      },
      ["memo"],
      memo,
      status
    );
    expect(next.fieldSources).toEqual([
      { propertyId: "status", source: "none", type: "status" },
    ]);
  });

  it("keeps a source that the new type also offers", () => {
    const next = replaceFieldAssignment(
      {
        ...empty,
        fieldSources: [
          { propertyId: "day", source: "publication-date", type: "date" },
        ],
      },
      ["day"],
      day,
      { id: "day2", name: "Day 2", type: "date" }
    );
    expect(next.fieldSources).toEqual([
      { propertyId: "day2", source: "publication-date", type: "date" },
    ]);
  });

  it("drops required and starts a fixed checkbox as off when the new column is a checkbox", () => {
    const next = replaceFieldAssignment(
      {
        fieldSettings: [{ propertyId: "memo", required: true }],
        fieldSources: [
          { propertyId: "memo", source: "fixed", type: "rich_text" },
        ],
        values: [{ propertyId: "memo", type: "rich_text", value: "text" }],
      },
      ["memo"],
      memo,
      pinned
    );
    expect(next.fieldSettings).toEqual([{ propertyId: "pin" }]);
    expect(next.fieldSources).toEqual([
      { propertyId: "pin", source: "fixed", type: "checkbox" },
    ]);
    expect(next.values).toEqual([
      { propertyId: "pin", type: "checkbox", value: false },
    ]);
  });

  it("carries a checkbox value between checkbox columns", () => {
    const next = replaceFieldAssignment(
      {
        ...empty,
        fieldSources: [
          { propertyId: "pin", source: "fixed", type: "checkbox" },
        ],
        values: [{ propertyId: "pin", type: "checkbox", value: true }],
      },
      ["pin"],
      pinned,
      flag
    );
    expect(next.values).toEqual([
      { propertyId: "flag", type: "checkbox", value: true },
    ]);
  });

  it.each([
    {
      from: { id: "n1", name: "N1", type: "number" },
      to: { id: "n2", name: "N2", type: "number" },
      value: "12.5",
    },
    {
      from: { id: "e1", name: "E1", type: "email" },
      to: { id: "e2", name: "E2", type: "email" },
      value: "me@example.test",
    },
    {
      from: { id: "p1", name: "P1", type: "phone_number" },
      to: { id: "p2", name: "P2", type: "phone_number" },
      value: "03-1234-5678",
    },
  ] as const satisfies {
    from: NotionProperty;
    to: NotionProperty;
    value: string;
  }[])(
    "carries a fixed $from.type value between columns of the same type",
    ({ from, to, value }) => {
      const next = replaceFieldAssignment(
        {
          ...empty,
          fieldSources: [
            { propertyId: from.id, source: "fixed", type: from.type },
          ],
          values: [{ propertyId: from.id, type: from.type, value }],
        },
        [from.id],
        from,
        to
      );
      expect(next.values).toEqual([
        { propertyId: to.id, type: to.type, value },
      ]);
    }
  );

  it("does not carry a number value into an email column", () => {
    const next = replaceFieldAssignment(
      {
        ...empty,
        fieldSources: [{ propertyId: "n1", source: "fixed", type: "number" }],
        values: [{ propertyId: "n1", type: "number", value: "12" }],
      },
      ["n1"],
      { id: "n1", name: "N1", type: "number" },
      { id: "e1", name: "E1", type: "email" }
    );
    expect(next.values).toEqual([]);
  });

  it("leaves other rows untouched", () => {
    const next = replaceFieldAssignment(
      {
        fieldSettings: [{ propertyId: "day" }, { propertyId: "memo" }],
        fieldSources: [
          { propertyId: "day", source: "none", type: "date" },
          { propertyId: "memo", source: "none", type: "rich_text" },
        ],
        values: [],
      },
      ["day", "memo"],
      day,
      status
    );
    expect(next.fieldSettings.map(({ propertyId }) => propertyId)).toEqual([
      "status",
      "memo",
    ]);
    expect(next.fieldSources).toContainEqual({
      propertyId: "memo",
      source: "none",
      type: "rich_text",
    });
  });
});

describe("files columns", () => {
  const files: NotionProperty = { id: "f1", name: "Files", type: "files" };
  const otherFiles: NotionProperty = { id: "f2", name: "More", type: "files" };

  it("adds a files column with no source", () => {
    expect(addFieldAssignment(empty, [], files).fieldSources).toEqual([
      { propertyId: "f1", source: "none", type: "files" },
    ]);
  });

  it("carries a fixed URL between files columns", () => {
    const url = "https://cdn.example.com/a.png";
    const next = replaceFieldAssignment(
      {
        ...empty,
        fieldSources: [{ propertyId: "f1", source: "fixed", type: "files" }],
        values: [{ propertyId: "f1", type: "files", value: url }],
      },
      ["f1"],
      files,
      otherFiles
    );
    expect(next.fieldSources).toEqual([
      { propertyId: "f2", source: "fixed", type: "files" },
    ]);
    expect(next.values).toEqual([
      { propertyId: "f2", type: "files", value: url },
    ]);
  });

  it("keeps an image source when replaced by another files column", () => {
    const next = replaceFieldAssignment(
      {
        ...empty,
        fieldSources: [
          { propertyId: "f1", source: "site-icon", type: "files" },
        ],
      },
      ["f1"],
      files,
      otherFiles
    );
    expect(next.fieldSources).toEqual([
      { propertyId: "f2", source: "site-icon", type: "files" },
    ]);
    expect(next.values).toEqual([]);
  });

  it("drops an image source to none when replaced by a rich text column", () => {
    const next = replaceFieldAssignment(
      {
        ...empty,
        fieldSources: [
          { propertyId: "f1", source: "author-avatar", type: "files" },
        ],
      },
      ["f1"],
      files,
      memo
    );
    expect(next.fieldSources).toEqual([
      { propertyId: "memo", source: "none", type: "rich_text" },
    ]);
  });
});

describe("fixedSourcesForEmptyRows", () => {
  it("pins a row that would lose its last value to an explicit fixed source", () => {
    expect(
      fixedSourcesForEmptyRows(
        [tags],
        [],
        [{ propertyId: "tags", type: "multi_select", value: [] }]
      )
    ).toEqual([{ propertyId: "tags", source: "fixed", type: "multi_select" }]);
  });

  it("pins a row whose value entry is gone", () => {
    expect(fixedSourcesForEmptyRows([tags], [], [])).toEqual([
      { propertyId: "tags", source: "fixed", type: "multi_select" },
    ]);
  });

  it("pins every type that can be left empty", () => {
    expect(
      fixedSourcesForEmptyRows(
        [category, memo, day],
        [],
        [
          { propertyId: "category", type: "select", value: "" },
          { propertyId: "memo", type: "rich_text", value: "" },
          { propertyId: "day", type: "date", value: "" },
        ]
      ).map(({ propertyId }) => propertyId)
    ).toEqual(["category", "memo", "day"]);
  });

  it("leaves rows that still hold a value alone", () => {
    expect(
      fixedSourcesForEmptyRows(
        [tags, category, flag],
        [],
        [
          { propertyId: "tags", type: "multi_select", value: ["a"] },
          { propertyId: "category", type: "select", value: "news" },
          { propertyId: "flag", type: "checkbox", value: false },
        ]
      )
    ).toEqual([]);
  });

  it("leaves rows that already have an explicit source alone", () => {
    expect(
      fixedSourcesForEmptyRows(
        [tags, memo],
        [
          { propertyId: "tags", source: "none", type: "multi_select" },
          { propertyId: "memo", source: "fixed", type: "rich_text" },
        ],
        []
      )
    ).toEqual([]);
  });

  it("only looks at the given rows", () => {
    expect(
      fixedSourcesForEmptyRows(
        [tags],
        [],
        [
          { propertyId: "title", type: "title", value: "" },
          { propertyId: "src", type: "url", value: "" },
          { propertyId: "tags", type: "multi_select", value: ["a"] },
        ]
      )
    ).toEqual([]);
  });
});

describe("acceptsCreatedOption", () => {
  const rows = [{ id: "tags" }, { id: "category" }];

  it("accepts a row whose source is the implicit fixed value", () => {
    expect(acceptsCreatedOption(rows, [], "tags")).toBe(true);
  });

  it("accepts a row whose source is an explicit fixed value", () => {
    expect(
      acceptsCreatedOption(
        rows,
        [{ propertyId: "tags", source: "fixed", type: "multi_select" }],
        "tags"
      )
    ).toBe(true);
  });

  it("rejects a row whose source was switched to none", () => {
    expect(
      acceptsCreatedOption(
        rows,
        [{ propertyId: "tags", source: "none", type: "multi_select" }],
        "tags"
      )
    ).toBe(false);
  });

  it("rejects a column that is no longer a row", () => {
    expect(acceptsCreatedOption([{ id: "category" }], [], "tags")).toBe(false);
  });
});

describe("unassignedRecommendedSources", () => {
  const none = (id: string, type: NotionProperty["type"]) => ({
    propertyId: id,
    source: "none",
    type,
  });

  it("recommends the status and multi-select columns with no source chosen, and nothing else", () => {
    expect(
      unassignedRecommendedSources({
        dismissedIds: new Set(),
        fieldSources: [],
        properties: [title, memo, status, category, tags, pinned],
        values: [],
      })
    ).toEqual([none("status", "status"), none("tags", "multi_select")]);
  });

  it("leaves out the columns already assigned and the ones the user removed", () => {
    expect(
      unassignedRecommendedSources({
        dismissedIds: new Set(["tags"]),
        fieldSources: [
          { propertyId: "status", source: "fixed", type: "status" },
        ],
        properties: [status, tags],
        values: [],
      })
    ).toEqual([]);
    expect(
      unassignedRecommendedSources({
        dismissedIds: new Set(),
        fieldSources: [],
        properties: [status, tags],
        values: [{ propertyId: "tags", type: "multi_select", value: ["a"] }],
      })
    ).toEqual([none("status", "status")]);
  });

  it("lists recommended columns as rows through splitFieldProperties without assigning them", () => {
    const listed = unassignedRecommendedSources({
      dismissedIds: new Set(),
      fieldSources: [],
      properties: [title, memo, status, pinned],
      values: [],
    });
    const { rows, unassigned } = splitFieldProperties({
      fieldSettings: [],
      fieldSources: [],
      listed,
      properties: [title, memo, status, pinned],
      values: [],
    });
    expect(ids(rows)).toEqual(["status"]);
    expect(ids(unassigned)).toEqual(["memo", "pin"]);
  });
});
