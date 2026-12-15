import { safeParse } from "valibot";
import { describe, expect, it } from "vitest";
import {
  MigratingNotionFormsSchema,
  NOTION_FORM_BLOCK_LIMIT,
  NOTION_FORM_SCHEMA_VERSION,
  NotionFormsSchema,
  notionFieldSources,
  notionFormContent,
} from "@/schemas/notion";
import { legacyReadLaterForm } from "../fixtures/notionLegacyForms";

describe("image sources in forms", () => {
  const form = {
    clipAction: "bookmark",
    databaseId: "00000000-0000-4000-8000-000000000001",
    dataSourceId: "00000000-0000-4000-8000-000000000002",
    defaults: [],
    detectExistingPages: false,
    id: "00000000-0000-4000-8000-000000000003",
    revision: 1,
    schemaVersion: NOTION_FORM_SCHEMA_VERSION,
  };
  const accepts = (overrides: Record<string, unknown>) =>
    safeParse(NotionFormsSchema, [{ ...form, ...overrides }]).success;

  it.each(["main-image", "author-avatar", "site-icon", "fixed", "none"])(
    "accepts %s for a files column",
    (source) => {
      expect(
        accepts({ fieldSources: [{ propertyId: "f", source, type: "files" }] })
      ).toBe(true);
    }
  );

  it.each(["rich_text", "url", "date", "number"] as const)(
    "rejects an image source for a %s column",
    (type) => {
      expect(
        accepts({
          fieldSources: [{ propertyId: "f", source: "site-icon", type }],
        })
      ).toBe(false);
    }
  );

  it("offers image sources only for files columns", () => {
    expect(notionFieldSources("files")).toEqual([
      "main-image",
      "author-avatar",
      "site-icon",
      "fixed",
      "none",
    ]);
    expect(notionFieldSources("rich_text")).toEqual([
      "page-title",
      "page-description",
      "author",
      "publication-date",
      "url",
      "fixed",
      "none",
    ]);
  });

  it.each(["main-image", "author-avatar", "site-icon"])(
    "accepts %s as the cover source",
    (coverSource) => {
      expect(accepts({ coverSource })).toBe(true);
    }
  );

  it("rejects an unknown cover source and accepts a form without one", () => {
    expect(accepts({ coverSource: "og-image" })).toBe(false);
    expect(accepts({})).toBe(true);
  });
});

describe("choose-at-save assignment in forms", () => {
  const form = {
    clipAction: "bookmark",
    databaseId: "00000000-0000-4000-8000-000000000001",
    dataSourceId: "00000000-0000-4000-8000-000000000002",
    defaults: [],
    detectExistingPages: false,
    id: "00000000-0000-4000-8000-000000000003",
    revision: 1,
    schemaVersion: NOTION_FORM_SCHEMA_VERSION,
  };
  const parse = (overrides: Record<string, unknown>) =>
    safeParse(NotionFormsSchema, [{ ...form, ...overrides }]);
  const atSave = (type: string) => ({
    fieldSources: [{ propertyId: "p", source: "at-save", type }],
  });

  it("reads stored current-version forms as they are", () => {
    expect(NOTION_FORM_SCHEMA_VERSION).toBe(2);
    const stored = {
      ...form,
      defaults: [{ propertyId: "rank", type: "select", value: "S" }],
      fieldSettings: [{ propertyId: "rank", required: true }],
      fieldSources: [
        { propertyId: "rank", source: "fixed", type: "select" },
        { propertyId: "tags", source: "none", type: "multi_select" },
      ],
    };
    for (const schema of [NotionFormsSchema, MigratingNotionFormsSchema]) {
      const result = safeParse(schema, [stored]);
      expect(result.success && result.output).toEqual([stored]);
    }
  });

  it("round-trips a form that chooses the value at save time", () => {
    const stored = {
      ...form,
      fieldSources: [
        { propertyId: "rank", source: "at-save", type: "select" },
        { propertyId: "tags", source: "at-save", type: "multi_select" },
        { propertyId: "state", source: "at-save", type: "status" },
      ],
    };
    const result = safeParse(
      MigratingNotionFormsSchema,
      JSON.parse(JSON.stringify([stored]))
    );
    expect(result.success && result.output).toEqual([stored]);
  });

  it.each(["select", "multi_select", "status"])(
    "accepts choosing at save for a %s column",
    (type) => {
      expect(parse(atSave(type)).success).toBe(true);
    }
  );

  it.each([
    "title",
    "rich_text",
    "url",
    "checkbox",
    "date",
    "number",
    "email",
    "phone_number",
    "files",
  ])("rejects choosing at save for a %s column", (type) => {
    expect(parse(atSave(type)).success).toBe(false);
  });

  it("offers choosing at save only for select-like columns, after unselected and fixed", () => {
    for (const type of ["select", "multi_select", "status"] as const) {
      expect(notionFieldSources(type)).toEqual(["none", "fixed", "at-save"]);
    }
    for (const type of [
      "rich_text",
      "url",
      "date",
      "files",
      "checkbox",
    ] as const) {
      expect(notionFieldSources(type)).not.toContain("at-save");
    }
  });

  it("rejects hiding a column that is chosen at save time", () => {
    expect(
      parse({
        ...atSave("select"),
        fieldSettings: [{ hidden: true, propertyId: "p" }],
      }).success
    ).toBe(false);
    expect(
      parse({
        ...atSave("select"),
        fieldSettings: [{ propertyId: "p", required: true }],
      }).success
    ).toBe(true);
  });

  it("rejects a fixed value held for a column that is chosen at save time", () => {
    expect(
      parse({
        ...atSave("select"),
        defaults: [{ propertyId: "p", type: "select", value: "S" }],
      }).success
    ).toBe(false);
  });
});

describe("Clip Action and content in forms", () => {
  const form = {
    clipAction: "bookmark",
    databaseId: "00000000-0000-4000-8000-000000000001",
    dataSourceId: "00000000-0000-4000-8000-000000000002",
    defaults: [],
    detectExistingPages: false,
    id: "00000000-0000-4000-8000-000000000003",
    revision: 1,
    schemaVersion: NOTION_FORM_SCHEMA_VERSION,
  };
  const parse = (overrides: Record<string, unknown>) =>
    safeParse(NotionFormsSchema, [{ ...form, ...overrides }]);

  it("accepts an existing Bookmark form without content", () => {
    expect(parse({}).success).toBe(true);
  });

  it("accepts a webpage-content form with content", () => {
    expect(
      parse({
        clipAction: "webpage-content",
        content: { imageSource: "main-image" },
      }).success
    ).toBe(true);
  });

  it("keeps content on a Bookmark form so the setting can rest there", () => {
    const result = parse({ content: { imageSource: "site-icon" } });
    expect(result.success && result.output[0]?.content).toEqual({
      imageSource: "site-icon",
    });
  });

  it.each([
    { clipAction: "other" },
    { content: { extra: 1 } },
    { content: { imageSource: "og-image" } },
  ])("rejects %j", (overrides) => {
    expect(parse(overrides).success).toBe(false);
  });

  describe("added blocks", () => {
    const withBlocks = (blocks: unknown) => parse({ content: { blocks } });

    it("accepts the four block types with their value settings", () => {
      const blocks = [
        { position: "before", text: "出典メモ\n二行目", type: "paragraph" },
        { position: "before", source: "author-avatar", type: "image" },
        {
          position: "after",
          source: "fixed",
          type: "image",
          url: "https://images.example.com/a.png",
        },
        { position: "after", type: "divider" },
        { position: "after", source: "url", type: "bookmark" },
        {
          position: "after",
          source: "fixed",
          type: "bookmark",
          url: "http://example.com/reference",
        },
      ];
      const result = withBlocks(blocks);
      expect(result.success && result.output[0]?.content?.blocks).toEqual(
        blocks
      );
    });

    it.each([
      [{ position: "after", text: "  ", type: "paragraph" }],
      [{ position: "after", text: "a".repeat(2001), type: "paragraph" }],
      [{ position: "after", type: "paragraph" }],
      [{ position: "middle", type: "divider" }],
      [{ type: "divider" }],
      [{ position: "after", text: "x", type: "divider" }],
      [{ position: "after", source: "fixed", type: "image" }],
      [
        {
          position: "after",
          source: "fixed",
          type: "image",
          url: "http://images.example.com/a.png",
        },
      ],
      [
        {
          position: "after",
          source: "main-image",
          type: "image",
          url: "https://images.example.com/a.png",
        },
      ],
      [{ position: "after", source: "url", type: "image" }],
      [{ position: "after", source: "main-image", type: "bookmark" }],
      [
        {
          position: "after",
          source: "fixed",
          type: "bookmark",
          url: "mailto:a@example.com",
        },
      ],
      [{ position: "after", text: "x", type: "heading_1" }],
    ])("rejects the block %j", (block) => {
      expect(withBlocks([block]).success).toBe(false);
    });

    it("limits the list and stores no empty list", () => {
      const dividers = (count: number) =>
        Array.from({ length: count }, () => ({
          position: "after",
          type: "divider",
        }));
      expect(withBlocks(dividers(NOTION_FORM_BLOCK_LIMIT)).success).toBe(true);
      expect(withBlocks(dividers(NOTION_FORM_BLOCK_LIMIT + 1)).success).toBe(
        false
      );
      expect(withBlocks([]).success).toBe(false);
    });
  });

  it("defaults to no image and no blocks when the form has no content", () => {
    expect(notionFormContent({})).toEqual({});
    expect(
      notionFormContent({ content: { imageSource: "site-icon" } })
    ).toEqual({ imageSource: "site-icon" });
  });

  describe("migrating a schema version 1 form", () => {
    const v1 = {
      clipAction: "webpage-content",
      databaseId: "00000000-0000-4000-8000-000000000001",
      dataSourceId: "00000000-0000-4000-8000-000000000002",
      defaults: [],
      detectExistingPages: false,
      id: "00000000-0000-4000-8000-000000000003",
      revision: 4,
      schemaVersion: 1,
    };
    const migrate = (overrides: Record<string, unknown>) => {
      const result = safeParse(MigratingNotionFormsSchema, [
        { ...v1, ...overrides },
      ]);
      return result.success ? result.output[0] : undefined;
    };

    it("reads a form that did not save the body as Bookmark and keeps its image and blocks", () => {
      const blocks = [{ position: "after", type: "divider" }];
      expect(
        migrate({
          content: { blocks, imageSource: "main-image", pageContent: false },
        })
      ).toMatchObject({
        clipAction: "bookmark",
        content: { blocks, imageSource: "main-image" },
        schemaVersion: NOTION_FORM_SCHEMA_VERSION,
      });
    });

    it("drops empty content when a form that did not save the body had nothing else", () => {
      const migrated = migrate({ content: { pageContent: false } });
      expect(migrated?.clipAction).toBe("bookmark");
      expect(migrated).not.toHaveProperty("content");
    });

    it("keeps Save Webpage for a form that saved the body", () => {
      const migrated = migrate({
        content: { imageSource: "site-icon", pageContent: true },
      });
      expect(migrated).toMatchObject({
        clipAction: "webpage-content",
        content: { imageSource: "site-icon" },
      });
      expect(migrated?.content).not.toHaveProperty("pageContent");
    });

    it("keeps Save Webpage for a form that stored no content", () => {
      const migrated = migrate({});
      expect(migrated?.clipAction).toBe("webpage-content");
      expect(migrated).not.toHaveProperty("content");
    });

    it("keeps Bookmark for a Bookmark form", () => {
      expect(
        migrate({
          clipAction: "bookmark",
          content: { imageSource: "site-icon", pageContent: true },
        })
      ).toMatchObject({
        clipAction: "bookmark",
        content: { imageSource: "site-icon" },
      });
    });
  });

  it("migrates a legacy form to Bookmark without adding content", () => {
    const result = safeParse(MigratingNotionFormsSchema, [legacyReadLaterForm]);
    expect(result.success && result.output).toEqual([
      {
        clipAction: "bookmark",
        databaseId: legacyReadLaterForm.databaseId,
        dataSourceId: legacyReadLaterForm.dataSourceId,
        defaults: [],
        detectExistingPages: false,
        id: legacyReadLaterForm.id,
        revision: 1,
        schemaVersion: NOTION_FORM_SCHEMA_VERSION,
      },
    ]);
    expect(result.success && result.output[0]).not.toHaveProperty("content");
  });
});
