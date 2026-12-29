import { describe, expect, it } from "vite-plus/test";
import { validateNotionPropertyInput } from "@/popup/panes/notion/notionPropertyValues";
import type { NotionProperty, NotionPropertyValue } from "@/schemas/notion";

const properties: NotionProperty[] = [
  { id: "title", name: "Title", type: "title" },
  { id: "count", name: "Count", type: "number" },
  { id: "mail", name: "Mail", type: "email" },
  { id: "tel", name: "Tel", type: "phone_number" },
  { id: "files", name: "Files", type: "files" },
];

function errorsFor(
  values: NotionPropertyValue[],
  fieldSettings?: { propertyId: string; required?: true }[]
) {
  return validateNotionPropertyInput(
    { title: "記事", url: "https://example.test/", values },
    properties,
    true,
    fieldSettings
  ).properties;
}

describe("validateNotionPropertyInput for number, email and phone number", () => {
  it.each([
    { id: "count", type: "number", value: "-12.5" },
    { id: "mail", type: "email", value: "not-checked-for-format" },
    { id: "tel", type: "phone_number", value: "+81 3-1234-5678" },
    { id: "count", type: "number", value: "" },
    { id: "mail", type: "email", value: "" },
    { id: "tel", type: "phone_number", value: "" },
  ] as const)("accepts $type value %j", ({ id, type, value }) => {
    expect(errorsFor([{ propertyId: id, type, value }]).size).toBe(0);
  });

  it.each([
    {
      id: "count",
      message: "半角の数値で入力してください。",
      type: "number",
      value: "1e3",
    },
    {
      id: "count",
      message: "半角の数値で入力してください。",
      type: "number",
      value: " ",
    },
    {
      id: "mail",
      message: "メールアドレスを200文字以内で入力してください。",
      type: "email",
      value: "a".repeat(201),
    },
    {
      id: "tel",
      message: "電話番号を200文字以内で入力してください。",
      type: "phone_number",
      value: "1".repeat(201),
    },
  ] as const)(
    "reports the format error for the $type value $value",
    ({ id, message, type, value }) => {
      expect(errorsFor([{ propertyId: id, type, value }]).get(id)).toBe(
        message
      );
    }
  );

  it("reports a required message for an empty value and keeps the format error when the value is present but invalid", () => {
    const settings = [
      { propertyId: "count", required: true },
      { propertyId: "mail", required: true },
    ] as const;
    const empty = errorsFor(
      [{ propertyId: "count", type: "number", value: "" }],
      [...settings]
    );
    expect(empty.get("count")).toBe(
      "必須のフィールドです。値を入力してください。"
    );
    expect(empty.get("mail")).toBe(
      "必須のフィールドです。値を入力してください。"
    );
    const invalid = errorsFor(
      [{ propertyId: "count", type: "number", value: "abc" }],
      [...settings]
    );
    expect(invalid.get("count")).toBe("半角の数値で入力してください。");
  });
});

describe("validateNotionPropertyInput for files", () => {
  it.each(["https://cdn.example.com/a.png", ""])("accepts %j", (value) => {
    expect(
      errorsFor([{ propertyId: "files", type: "files", value }]).size
    ).toBe(0);
  });

  it.each([
    "http://cdn.example.com/a.png",
    "https://localhost/a.png",
    "https://10.0.0.1/a.png",
    "data:image/png;base64,AAAA",
    "not a url",
    `https://cdn.example.com/${"a".repeat(2000)}`,
  ])("reports the format error for %j", (value) => {
    expect(
      errorsFor([{ propertyId: "files", type: "files", value }]).get("files")
    ).toBe("公開 HTTPS の URL を2,000文字以内で入力してください。");
  });
});

describe("validateNotionPropertyInput for optional page fields", () => {
  it("accepts blank title, URL, and cover when creating without page metadata", () => {
    const errors = validateNotionPropertyInput(
      { coverUrl: "", title: "", url: "", values: [] },
      properties,
      false
    );
    expect(errors.title).toBeUndefined();
    expect(errors.url).toBeUndefined();
    expect(errors.cover).toBeUndefined();
  });

  it("rejects invalid optional fields when they are filled in", () => {
    const errors = validateNotionPropertyInput(
      {
        coverUrl: "http://images.example.test/cover.png",
        title: "x".repeat(2001),
        url: "not a URL",
        values: [],
      },
      properties,
      false
    );
    expect(errors.title).toBeDefined();
    expect(errors.url).toBeDefined();
    expect(errors.cover).toBeDefined();
  });

  it("rejects a value saved for the old type of a Notion column", () => {
    expect(
      errorsFor([{ propertyId: "count", type: "rich_text", value: "1" }]).has(
        "count"
      )
    ).toBe(true);
  });
});
