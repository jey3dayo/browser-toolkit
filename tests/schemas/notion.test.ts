import { safeParse } from "valibot";
import { describe, expect, it, vi } from "vitest";
import {
  MigratingNotionFormsSchema,
  NOTION_CONTACT_TEXT_LIMIT,
  NOTION_EXISTING_PAGE_LIMIT,
  NOTION_FORM_BLOCK_LIMIT,
  NOTION_FORM_SCHEMA_VERSION,
  NOTION_OPTION_COLORS,
  NOTION_PROTOCOL_VERSION,
  NotionApiSourceSchema,
  NotionContactTextSchema,
  NotionCreatePageResultSchema,
  NotionCreatePageSuccessSchema,
  NotionErrorSchema,
  NotionExternalFileUrlSchema,
  NotionFormsSchema,
  NotionGetDatabaseSchemaSuccessSchema,
  NotionNumberSchema,
  NotionRequestSchema,
  notionFieldSources,
  notionFormContent,
} from "@/schemas/notion";
import { safeParseNotionCache } from "@/schemas/notion_cache";
import { notionDestinationId } from "@/utils/notion_destination";
import { legacyReadLaterForm } from "../fixtures/notionLegacyForms";

it("validates destination emojis when the v flag is unavailable", async () => {
  const unicodeSets = Object.getOwnPropertyDescriptor(
    RegExp.prototype,
    "unicodeSets"
  );
  Reflect.deleteProperty(RegExp.prototype, "unicodeSets");
  vi.resetModules();
  try {
    const { NotionDestinationIconSchema } = await import(
      "@/schemas/notion-shared"
    );
    for (const emoji of ["🇯🇵", "✈️", "👩🏽‍💻", "👨‍👩‍👧‍👦", "👍🏽", "1️⃣", "1⃣"]) {
      expect(
        safeParse(NotionDestinationIconSchema, { emoji, type: "emoji" })
          .success,
        emoji
      ).toBe(true);
    }
    for (const emoji of ["📌‍📌", "📌📌", "📌🏽", "🇿🇿", "👩🏽‍✈", "✈️ "]) {
      expect(
        safeParse(NotionDestinationIconSchema, { emoji, type: "emoji" })
          .success,
        emoji
      ).toBe(false);
    }
  } finally {
    if (unicodeSets) {
      Object.defineProperty(RegExp.prototype, "unicodeSets", unicodeSets);
    }
    vi.resetModules();
  }
});

describe("NotionNumberSchema", () => {
  it.each([
    { input: "123", output: 123 },
    { input: "123.45", output: 123.45 },
    { input: ".5", output: 0.5 },
    { input: "-3", output: -3 },
    { input: "+7.25", output: 7.25 },
    { input: "  42  ", output: 42 },
    { input: "0", output: 0 },
  ])("converts $input to the number $output", ({ input, output }) => {
    const result = safeParse(NotionNumberSchema, input);
    expect(result.success && result.output).toBe(output);
  });

  it.each([
    "",
    "   ",
    "abc",
    "1e3",
    "1E3",
    "0x10",
    "1,000",
    "１２３",
    "1.",
    ".",
    "--1",
    "1 2",
    "Infinity",
    "NaN",
    `1${"0".repeat(400)}`,
  ])("rejects %j", (input) => {
    expect(safeParse(NotionNumberSchema, input).success).toBe(false);
  });
});

describe("NotionContactTextSchema", () => {
  it("trims the value and accepts any text up to the Notion limit", () => {
    const result = safeParse(NotionContactTextSchema, "  not-an-address  ");
    expect(result.success && result.output).toBe("not-an-address");
    expect(
      safeParse(
        NotionContactTextSchema,
        `${"a".repeat(NOTION_CONTACT_TEXT_LIMIT)}  `
      ).success
    ).toBe(true);
  });

  it.each([
    { name: "empty", value: "" },
    { name: "whitespace only", value: " \t " },
    {
      name: "over the limit",
      value: "a".repeat(NOTION_CONTACT_TEXT_LIMIT + 1),
    },
    { name: "containing a line feed", value: "a\nb" },
    { name: "containing a carriage return", value: "a\rb" },
  ])("rejects a value that is $name", ({ value }) => {
    expect(safeParse(NotionContactTextSchema, value).success).toBe(false);
  });
});

describe("NotionApiSourceSchema", () => {
  const SOURCE = "00000000-0000-4000-8000-000000000002";
  const DATABASE = "00000000-0000-4000-8000-000000000001";

  it("reads number, email, phone_number and files columns as plain typed properties and drops unsupported ones", () => {
    const result = safeParse(NotionApiSourceSchema, {
      id: SOURCE,
      in_trash: false,
      object: "data_source",
      parent: { database_id: DATABASE, type: "database_id" },
      properties: {
        Count: {
          id: "n",
          name: "Count",
          number: { format: "yen" },
          type: "number",
        },
        Email: { email: {}, id: "e", name: "Email", type: "email" },
        Files: { files: {}, id: "f", name: "Files", type: "files" },
        People: { id: "p", name: "People", people: {}, type: "people" },
        Phone: {
          id: "t",
          name: "Phone",
          phone_number: {},
          type: "phone_number",
        },
      },
    });
    expect(result.success && result.output.properties).toEqual([
      { id: "n", name: "Count", type: "number" },
      { id: "e", name: "Email", type: "email" },
      { id: "f", name: "Files", type: "files" },
      { id: "t", name: "Phone", type: "phone_number" },
    ]);
  });
});

describe("option colors", () => {
  const SOURCE = "00000000-0000-4000-8000-000000000002";
  const DATABASE = "00000000-0000-4000-8000-000000000001";
  const DESTINATION = { databaseId: DATABASE, dataSourceId: SOURCE };
  const CACHE_KEY = notionDestinationId(DESTINATION);

  function source(properties: Record<string, unknown>) {
    return safeParse(NotionApiSourceSchema, {
      id: SOURCE,
      in_trash: false,
      object: "data_source",
      parent: { database_id: DATABASE, type: "database_id" },
      properties,
    });
  }

  it("reads the color of select, multi_select and status options", () => {
    const result = source({
      Stage: {
        id: "s",
        name: "Stage",
        status: {
          groups: [
            { color: "gray", id: "g", name: "To-do", option_ids: ["o3"] },
          ],
          options: [{ color: "blue", id: "o3", name: "Open" }],
        },
        type: "status",
      },
      Tags: {
        id: "t",
        multi_select: {
          options: NOTION_OPTION_COLORS.map((color) => ({
            color,
            id: color,
            name: color,
          })),
        },
        name: "Tags",
        type: "multi_select",
      },
      Type: {
        id: "y",
        name: "Type",
        select: { options: [{ color: "purple", id: "o1", name: "Memo" }] },
        type: "select",
      },
    });
    expect(result.success).toBe(true);
    const properties = result.success ? result.output.properties : [];
    const colorsOf = (id: string) =>
      properties.flatMap((property) =>
        property.id === id && "options" in property
          ? property.options.map((option) => option.color)
          : []
      );
    expect(colorsOf("t")).toEqual([...NOTION_OPTION_COLORS]);
    expect(colorsOf("y")).toEqual(["purple"]);
    expect(colorsOf("s")).toEqual(["blue"]);
  });

  it("keeps an option without a color readable and has no color key", () => {
    const result = source({
      Type: {
        id: "y",
        name: "Type",
        select: { options: [{ id: "o1", name: "Memo" }] },
        type: "select",
      },
    });
    expect(result.success && result.output.properties).toStrictEqual([
      {
        id: "y",
        name: "Type",
        options: [{ id: "o1", name: "Memo" }],
        type: "select",
      },
    ]);
  });

  it("reads an unknown or non-string color as default", () => {
    const result = source({
      Type: {
        id: "y",
        name: "Type",
        select: {
          options: [
            { color: "teal", id: "o1", name: "Memo" },
            { color: null, id: "o2", name: "Note" },
            { color: 3, id: "o3", name: "Idea" },
          ],
        },
        type: "select",
      },
    });
    expect(result.success).toBe(true);
    const [property] = result.success ? result.output.properties : [];
    expect(
      property && "options" in property
        ? property.options.map(({ color }) => color)
        : []
    ).toEqual(["default", "default", "default"]);
  });

  it("passes the color through the schema response and the destination cache", () => {
    const properties = [
      {
        id: "t",
        name: "Tags",
        options: [{ color: "red", id: "o1", name: "Urgent" }],
        type: "multi_select",
      },
    ];
    const response = safeParse(NotionGetDatabaseSchemaSuccessSchema, {
      ...DESTINATION,
      properties,
    });
    expect(response.success && response.output.properties).toEqual(properties);
    const cache = safeParseNotionCache({
      connection: "a".repeat(64),
      destinations: {},
      schemas: {
        [CACHE_KEY]: { fetchedAt: 1, properties },
      },
    });
    expect(cache?.schemas[CACHE_KEY]?.properties).toEqual(properties);
  });

  it("reads a cache saved before colors existed without a color key", () => {
    const properties = [
      {
        id: "s",
        name: "Stage",
        options: [{ id: "o1", name: "Open" }],
        type: "status",
      },
    ];
    const cache = safeParseNotionCache({
      connection: "a".repeat(64),
      destinations: {},
      schemas: { [CACHE_KEY]: { fetchedAt: 1, properties } },
      searchSchemas: { fetchedAt: 1, properties: { [CACHE_KEY]: properties } },
    });
    expect(CACHE_KEY).toBe(`${DATABASE}/${SOURCE}`);
    expect(cache?.schemas[CACHE_KEY]?.properties).toStrictEqual(properties);
    expect(cache?.schemas[SOURCE]).toBeUndefined();
    expect(cache?.searchSchemas?.properties[CACHE_KEY]).toStrictEqual(
      properties
    );
    const stored = cache?.schemas[CACHE_KEY]?.properties[0];
    const options =
      stored && stored.type === "status" ? stored.options : undefined;
    expect(options).toEqual([{ id: "o1", name: "Open" }]);
    expect(options?.some((option) => "color" in option)).toBe(false);
  });
});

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

describe("NotionExternalFileUrlSchema", () => {
  it.each([
    "https://cdn.example.com/a.png",
    "https://cdn.example.com/a.png?size=2#x",
  ])("accepts %s", (url) => {
    expect(safeParse(NotionExternalFileUrlSchema, url).success).toBe(true);
  });

  it.each([
    "http://cdn.example.com/a.png",
    "https://localhost/a.png",
    "https://10.0.0.1/a.png",
    "data:image/png;base64,AAAA",
    `https://cdn.example.com/${"a".repeat(2000)}`,
  ])("rejects %s", (url) => {
    expect(safeParse(NotionExternalFileUrlSchema, url).success).toBe(false);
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

describe("NotionCreatePageSuccessSchema content result", () => {
  const page = {
    pageId: "00000000-0000-4000-8000-000000000005",
    url: "https://www.notion.so/page",
  };
  const accepts = (content: unknown) =>
    safeParse(NotionCreatePageSuccessSchema, { ...page, content }).success;

  it("accepts a page without a content result", () => {
    expect(safeParse(NotionCreatePageSuccessSchema, page).success).toBe(true);
  });

  it("accepts a complete and a partial content result", () => {
    expect(accepts({ saved: 250, total: 250 })).toBe(true);
    expect(
      accepts({
        error: { kind: "forbidden", status: 403 },
        saved: 100,
        total: 250,
      })
    ).toBe(true);
  });

  it.each([
    { saved: -1, total: 2 },
    { saved: 1.5, total: 2 },
    { saved: 1 },
    { error: { kind: "unknown" }, saved: 1, total: 2 },
  ])("rejects %j", (content) => {
    expect(accepts(content)).toBe(false);
  });
});

describe("existing page detection", () => {
  const existingPage = {
    pageId: "0ea6f42e-b942-40dc-8392-07b79563c2b0",
    title: "Saved article",
    url: "https://www.notion.so/existing",
  };
  const createRequest = {
    action: "notionCreatePage",
    connectionId: "a".repeat(64),
    formId: "cab599e2-fed0-4506-84fa-9b00ada50792",
    revision: 1,
    title: "Article",
    url: "https://example.test/article",
    values: [],
    version: NOTION_PROTOCOL_VERSION,
  };
  const acceptsResult = (value: unknown) =>
    safeParse(NotionCreatePageResultSchema, value).success;
  const acceptsRequest = (extra: Record<string, unknown>) =>
    safeParse(NotionRequestSchema, { ...createRequest, ...extra }).success;

  it("accepts one to five existing pages as the result of a save", () => {
    expect(acceptsResult({ existing: [existingPage], more: false })).toBe(true);
    expect(
      acceptsResult({
        existing: Array.from(
          { length: NOTION_EXISTING_PAGE_LIMIT },
          () => existingPage
        ),
        more: true,
      })
    ).toBe(true);
  });

  it.each([
    { existing: [], more: false },
    {
      existing: Array.from(
        { length: NOTION_EXISTING_PAGE_LIMIT + 1 },
        () => existingPage
      ),
      more: true,
    },
    {
      existing: [{ ...existingPage, url: "http://www.notion.so/existing" }],
      more: false,
    },
    { existing: [existingPage] },
  ])("rejects the malformed result %j", (value) => {
    expect(acceptsResult(value)).toBe(false);
  });

  it("accepts a save request and rejects one that tries to skip detection", () => {
    expect(acceptsRequest({})).toBe(true);
    expect(acceptsRequest({ allowDuplicate: true })).toBe(false);
  });
});

describe("notionOverwritePage request", () => {
  const request = {
    action: "notionOverwritePage",
    connectionId: "a".repeat(64),
    formId: "cab599e2-fed0-4506-84fa-9b00ada50792",
    pageId: "0ea6f42e-b942-40dc-8392-07b79563c2b0",
    revision: 1,
    title: "Article",
    url: "https://example.test/article",
    values: [],
    version: NOTION_PROTOCOL_VERSION,
  };
  const accepts = (value: unknown) =>
    safeParse(NotionRequestSchema, value).success;

  it("accepts the page to overwrite with the clip input", () => {
    expect(accepts(request)).toBe(true);
    expect(
      accepts({
        ...request,
        coverUrl: "https://example.test/cover.png",
        sourceUrl: "https://example.test/article",
      })
    ).toBe(true);
  });

  it.each([
    { extra: "an unknown key", value: { ...request, extra: true } },
    { extra: "blocks", value: { ...request, blocks: [] } },
    { extra: "allowDuplicate", value: { ...request, allowDuplicate: true } },
    { extra: "erase_content", value: { ...request, erase_content: true } },
    { extra: "no pageId", value: { ...request, pageId: undefined } },
    { extra: "a non-UUID pageId", value: { ...request, pageId: "page" } },
    { extra: "no connectionId", value: { ...request, connectionId: "a" } },
    { extra: "a stale version", value: { ...request, version: 2 } },
    { extra: "no version", value: { ...request, version: undefined } },
  ])("rejects a request with $extra", ({ value }) => {
    expect(accepts(value)).toBe(false);
  });

  it.each(["update-forbidden", "page-not-found"])(
    "accepts the %s error kind",
    (kind) => {
      expect(safeParse(NotionErrorSchema, { kind }).success).toBe(true);
    }
  );
});
