import { safeParse } from "valibot";
import { describe, expect, it } from "vitest";
import {
  NOTION_CONTACT_TEXT_LIMIT,
  NOTION_FORM_SCHEMA_VERSION,
  NotionApiSourceSchema,
  NotionContactTextSchema,
  NotionExternalFileUrlSchema,
  NotionFormsSchema,
  NotionNumberSchema,
  notionFieldSources,
} from "@/schemas/notion";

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
