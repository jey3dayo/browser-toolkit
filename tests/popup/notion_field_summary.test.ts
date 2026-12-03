import { describe, expect, it } from "vitest";
import {
  coverRowValue,
  fieldRowValue,
  titleRowValue,
  urlRowName,
  urlRowValue,
} from "@/popup/panes/notion/notionFieldSummary";
import {
  formBlockValue,
  pageContentValue,
} from "@/popup/panes/notion/notionFormBlocks";
import type { NotionProperty } from "@/schemas/notion";

const memo: NotionProperty = { id: "memo", name: "Memo", type: "rich_text" };
const pinned: NotionProperty = { id: "pin", name: "Pinned", type: "checkbox" };
const status: NotionProperty = {
  id: "status",
  name: "Status",
  options: [{ id: "inbox", name: "Inbox" }],
  type: "status",
};
const tags: NotionProperty = {
  id: "tags",
  name: "Tags",
  options: [
    { id: "tech", name: "技術" },
    { id: "design", name: "デザイン" },
  ],
  type: "multi_select",
};

describe("closed row values", () => {
  it("shows a page source as its label with the icon of that source", () => {
    expect(fieldRowValue("publication-date", memo, undefined)).toEqual({
      icon: "calendar",
      kind: "page",
      label: "公開日",
    });
  });

  it("keeps the fixed text of a page title as its fallback only", () => {
    const entry = { propertyId: "memo", type: "rich_text", value: " 予備 " };
    expect(fieldRowValue("page-title", memo, entry)).toMatchObject({
      fallback: "予備",
      kind: "page",
      label: "ページタイトル",
    });
    expect(fieldRowValue("page-description", memo, entry)).not.toHaveProperty(
      "fallback"
    );
  });

  it("shows a column chosen at save time as a choice, apart from the one typed at clip time", () => {
    expect(fieldRowValue("at-save", tags, undefined)).toEqual({
      kind: "choose",
      label: "保存時に選択",
    });
  });

  it("shows fixed values as the values themselves, by choice name", () => {
    expect(
      fieldRowValue("fixed", tags, {
        propertyId: "tags",
        type: "multi_select",
        value: ["design", "gone"],
      })
    ).toEqual({
      kind: "fixed",
      values: ["デザイン", "利用できなくなった選択肢"],
    });
    expect(fieldRowValue("fixed", pinned, undefined)).toEqual({
      kind: "fixed",
      values: ["オフ"],
    });
  });

  it("marks a fixed source without a value as unset", () => {
    expect(fieldRowValue("fixed", memo, undefined)).toEqual({ kind: "unset" });
    expect(titleRowValue("fixed", "  ")).toEqual({ kind: "unset" });
  });

  it("says unselected for a choice column, as plain text without a source and as a neutral chip for an empty fixed value", () => {
    const unselected = { kind: "none", label: "未選択" };
    expect(fieldRowValue("none", tags, undefined)).toEqual(unselected);
    expect(fieldRowValue("none", status, undefined)).toEqual(unselected);
    expect(
      fieldRowValue("fixed", tags, {
        propertyId: "tags",
        type: "multi_select",
        value: [],
      })
    ).toEqual({ kind: "unset", label: "未選択" });
    expect(fieldRowValue("none", memo, undefined)).toEqual({
      kind: "none",
      label: "クリップ時に入力",
    });
  });

  it("tells a column without a value from a cover without a source", () => {
    expect(fieldRowValue("none", memo, undefined)).toEqual({
      kind: "none",
      label: "クリップ時に入力",
    });
    expect(coverRowValue(undefined)).toEqual({ kind: "none", label: "なし" });
    expect(coverRowValue("main-image")).toMatchObject({
      kind: "page",
      label: "メイン画像",
    });
  });

  it("names the URL row after its column and falls back to the title link", () => {
    expect(urlRowName({ columnName: "Original URL", needsColumn: false })).toBe(
      "Original URL"
    );
    expect(urlRowName({ needsColumn: false })).toBe("タイトルのリンク");
    expect(urlRowValue("https://example.com/")).toMatchObject({
      fallback: "https://example.com/",
      label: "ページ URL",
    });
    expect(urlRowValue("")).not.toHaveProperty("fallback");
  });

  it("gives block rows the same kinds and leaves a divider without a value", () => {
    expect(
      formBlockValue({ position: "after", text: "出典", type: "paragraph" })
    ).toEqual({ kind: "fixed", values: ["出典"] });
    expect(
      formBlockValue({ position: "after", text: "", type: "paragraph" })
    ).toEqual({ kind: "unset" });
    expect(
      formBlockValue({ position: "after", source: "url", type: "bookmark" })
    ).toMatchObject({ kind: "page", label: "ページ URL" });
    expect(
      formBlockValue({ position: "before", type: "divider" })
    ).toBeUndefined();
    expect(pageContentValue(true)).toMatchObject({
      kind: "page",
      label: "記事の本文",
    });
    expect(pageContentValue(false)).toEqual({
      kind: "none",
      label: "保存しない",
    });
  });
});
