import { safeParse } from "valibot";
import { describe, expect, it } from "vitest";
import {
  NOTION_CONTACT_TEXT_LIMIT,
  NotionApiSourceSchema,
  NotionContactTextSchema,
  NotionNumberSchema,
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

  it("reads number, email and phone_number columns as plain typed properties and drops unsupported ones", () => {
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
      { id: "t", name: "Phone", type: "phone_number" },
    ]);
  });
});
