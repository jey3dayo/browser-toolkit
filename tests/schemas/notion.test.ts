import { safeParse } from "valibot";
import { describe, expect, it } from "vite-plus/test";
import {
  NOTION_CONTACT_TEXT_LIMIT,
  NOTION_EXISTING_PAGE_LIMIT,
  NOTION_OPTION_COLORS,
  NOTION_PROTOCOL_VERSION,
  NotionApiDatabaseSchema,
  NotionApiSourceSchema,
  NotionContactTextSchema,
  NotionCreatePageResultSchema,
  NotionCreatePageSuccessSchema,
  NotionDatabaseOptionSchema,
  NotionExternalFileUrlSchema,
  NotionGetDatabaseSchemaSuccessSchema,
  NotionNumberSchema,
  NotionRequestSchema,
} from "@/schemas/notion";
import { safeParseNotionCache } from "@/schemas/notion_cache";
import { notionDestinationId } from "@/utils/notion_destination";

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

describe("NotionExternalFileUrlSchema", () => {
  it.each([
    "https://cdn.example.com/a.png",
    "https://cdn.example.com/a.png?size=2#x",
    "https://172.15.255.255/a.png",
    "https://172.32.0.0/a.png",
  ])("accepts %s", (url) => {
    expect(safeParse(NotionExternalFileUrlSchema, url).success).toBe(true);
  });

  it.each([
    "http://cdn.example.com/a.png",
    "https://localhost/a.png",
    "https://localhost./a.png",
    "https://images.office.local/a.png",
    "https://images.office.internal./a.png",
    "https://user:password@cdn.example.com/a.png",
    "https://172.16.0.0/a.png",
    "https://172.31.255.255/a.png",
    "https://10.0.0.1/a.png",
    "data:image/png;base64,AAAA",
    `https://cdn.example.com/${"a".repeat(2000)}`,
  ])("rejects %s", (url) => {
    expect(safeParse(NotionExternalFileUrlSchema, url).success).toBe(false);
  });
});

describe("destination external icon", () => {
  const DATABASE = "83e076b0-c28d-43e7-9d5c-ca09aa784a8d";
  const SOURCE = "d4f1e2a3-1b2c-4d3e-8f4a-5b6c7d8e9f01";
  const URL_ICON = "https://cdn.example.com/icon.png";
  const apiIcon = (icon: unknown) => {
    const result = safeParse(NotionApiDatabaseSchema, {
      icon,
      id: DATABASE,
      object: "database",
    });
    return result.success ? result.output.icon : "invalid";
  };

  it("reads an external icon from the Notion API into the stored shape", () => {
    expect(
      apiIcon({ external: { url: URL_ICON }, type: "external" })
    ).toStrictEqual({
      type: "external",
      url: URL_ICON,
    });
  });

  it.each([
    { file: { url: URL_ICON }, type: "file" },
    { external: { url: "http://cdn.example.com/icon.png" }, type: "external" },
    { external: { url: "https://localhost/icon.png" }, type: "external" },
    { external: { url: "https://192.168.0.1/icon.png" }, type: "external" },
    { external: {}, type: "external" },
    { type: "custom_emoji" },
  ])("drops an icon the screen cannot load ($type)", (icon) => {
    expect(apiIcon(icon)).toBeUndefined();
  });

  it("keeps reading emoji icons", () => {
    expect(apiIcon({ emoji: "📌", type: "emoji" })).toStrictEqual({
      emoji: "📌",
      type: "emoji",
    });
  });

  it.each([
    { emoji: "📌", type: "emoji" },
    { type: "external", url: URL_ICON },
  ])("accepts the stored icon $type in a destination", (icon) => {
    const result = safeParse(NotionDatabaseOptionSchema, {
      databaseId: DATABASE,
      dataSourceId: SOURCE,
      icon,
      label: "Bookmarks",
    });
    expect(result.success && result.output.icon).toStrictEqual(icon);
  });

  it.each([
    { type: "external", url: "https://10.0.0.1/icon.png" },
    { type: "external", url: "http://cdn.example.com/icon.png" },
    { external: { url: URL_ICON }, type: "external" },
    { file: { url: URL_ICON }, type: "file" },
  ])("drops a stored icon that is not a public HTTPS image ($type)", (icon) => {
    const result = safeParse(NotionDatabaseOptionSchema, {
      databaseId: DATABASE,
      dataSourceId: SOURCE,
      icon,
      label: "Bookmarks",
    });
    expect(result.success && result.output.icon).toBeUndefined();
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
});
