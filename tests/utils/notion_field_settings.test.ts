import { describe, expect, it } from "vite-plus/test";
import type { NotionProperty, NotionPropertyValue } from "@/schemas/notion";
import {
  missingRequiredPropertyIds,
  orderNotionProperties,
} from "@/utils/notion_field_settings";

const properties: NotionProperty[] = [
  { id: "title", name: "Title", type: "title" },
  { id: "notes", name: "Notes", type: "rich_text" },
  { id: "check", name: "Check", type: "checkbox" },
  { id: "tags", name: "Tags", options: [], type: "multi_select" },
  { id: "date", name: "Date", type: "date" },
];

describe("orderNotionProperties", () => {
  it("puts configured columns first in setting order and keeps the rest in schema order", () => {
    const ordered = orderNotionProperties(properties, [
      { propertyId: "date" },
      { propertyId: "notes", required: true },
    ]);
    expect(ordered.map(({ id }) => id)).toEqual([
      "date",
      "notes",
      "title",
      "check",
      "tags",
    ]);
  });

  it("keeps schema order without settings and ignores settings for missing columns", () => {
    const schemaOrder = properties.map(({ id }) => id);
    expect(orderNotionProperties(properties).map(({ id }) => id)).toEqual(
      schemaOrder
    );
    expect(
      orderNotionProperties(properties, [{ propertyId: "gone" }]).map(
        ({ id }) => id
      )
    ).toEqual(schemaOrder);
  });
});

describe("missingRequiredPropertyIds", () => {
  const settings = [
    { propertyId: "notes", required: true },
    { propertyId: "tags", required: true },
    { propertyId: "check", required: true },
    { propertyId: "title", required: true },
    { hidden: true, propertyId: "date" },
    { propertyId: "gone", required: true },
  ] as const;

  it("reports required columns with no entry", () => {
    expect(missingRequiredPropertyIds(properties, [], settings)).toEqual([
      "notes",
      "tags",
    ]);
  });

  it.each([
    { name: "whitespace-only text", value: "  \n" },
    { name: "an empty string", value: "" },
  ])("treats $name as empty", ({ value }) => {
    const values: NotionPropertyValue[] = [
      { propertyId: "notes", type: "rich_text", value },
      { propertyId: "tags", type: "multi_select", value: ["a"] },
    ];
    expect(missingRequiredPropertyIds(properties, values, settings)).toEqual([
      "notes",
    ]);
  });

  it("treats an empty list as empty and a filled one as present", () => {
    const filled: NotionPropertyValue[] = [
      { propertyId: "notes", type: "rich_text", value: "本文" },
      { propertyId: "tags", type: "multi_select", value: ["a"] },
    ];
    expect(missingRequiredPropertyIds(properties, filled, settings)).toEqual(
      []
    );
    expect(
      missingRequiredPropertyIds(
        properties,
        [
          { propertyId: "notes", type: "rich_text", value: "本文" },
          { propertyId: "tags", type: "multi_select", value: [] },
        ],
        settings
      )
    ).toEqual(["tags"]);
  });

  it.each([
    { type: "number", value: "0" },
    { type: "email", value: "me@example.test" },
    { type: "phone_number", value: "0312345678" },
  ] as const)(
    "treats a $type column as missing when empty or whitespace-only and as present when filled",
    ({ type, value }) => {
      const columns: NotionProperty[] = [{ id: "col", name: "Col", type }];
      const required = [{ propertyId: "col", required: true }] as const;
      for (const blank of ["", "  \t"]) {
        expect(
          missingRequiredPropertyIds(
            columns,
            [{ propertyId: "col", type, value: blank }],
            required
          )
        ).toEqual(["col"]);
      }
      expect(
        missingRequiredPropertyIds(
          columns,
          [{ propertyId: "col", type, value }],
          required
        )
      ).toEqual([]);
    }
  );

  it("returns nothing without settings", () => {
    expect(missingRequiredPropertyIds(properties, [])).toEqual([]);
  });
});
