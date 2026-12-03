import { describe, expect, it } from "vitest";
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

describe("validateNotionPropertyInput for required choice columns", () => {
  const choiceColumns: NotionProperty[] = [
    { id: "rank", name: "rank", options: [], type: "select" },
    { id: "tags", name: "タグ", options: [], type: "multi_select" },
    { id: "state", name: "状態", options: [], type: "status" },
    { id: "memo", name: "メモ", type: "rich_text" },
  ];

  it("asks to choose for select, multi-select and status columns and to type for the others", () => {
    const { properties: errors } = validateNotionPropertyInput(
      { title: "記事", url: "https://example.test/", values: [] },
      choiceColumns,
      true,
      choiceColumns.map(({ id }) => ({ propertyId: id, required: true }))
    );
    for (const id of ["rank", "tags", "state"]) {
      expect(errors.get(id)).toBe("必須のフィールドです。選択してください。");
    }
    expect(errors.get("memo")).toBe(
      "必須のフィールドです。値を入力してください。"
    );
  });
});
