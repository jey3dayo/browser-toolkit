import { describe, expect, it } from "vite-plus/test";
import {
  fieldRowValue,
  titleRowValue,
  urlRowValue,
} from "@/popup/panes/notion/notionFieldSummary";
import { formBlockValue } from "@/popup/panes/notion/notionFormBlocks";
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

  it("omits the URL fallback when it is empty", () => {
    expect(urlRowValue("https://example.com/")).toHaveProperty(
      "fallback",
      "https://example.com/"
    );
    expect(urlRowValue("")).not.toHaveProperty("fallback");
  });

  it("gives block rows the same kinds and leaves a divider without a value", () => {
    expect(
      formBlockValue({ position: "after", text: "出典", type: "paragraph" })
    ).toEqual({
      kind: "fixed",
      values: ["出典"],
    });
    expect(
      formBlockValue({ position: "after", text: "", type: "paragraph" })
    ).toEqual({
      kind: "unset",
    });
    expect(
      formBlockValue({ position: "after", source: "url", type: "bookmark" })
    ).toMatchObject({
      kind: "page",
    });
    expect(
      formBlockValue({ position: "before", type: "divider" })
    ).toBeUndefined();
  });
});
