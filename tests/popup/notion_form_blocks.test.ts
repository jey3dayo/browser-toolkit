import { describe, expect, it } from "vitest";
import {
  contentRows,
  describeFormBlock,
  type FormBlockRow,
  formBlockErrors,
  formBlockRows,
  formBlockSummary,
  newFormBlock,
  normalizeFormBlock,
  PAGE_CONTENT_ROW_ID,
  reorderFormBlockRows,
} from "@/popup/panes/notion/notionFormBlocks";
import { storedFormContent } from "@/popup/panes/notion/notionFormContentSettings";
import type { NotionFormBlock } from "@/schemas/notion";

const note: FormBlockRow = {
  block: { position: "after", text: "メモ", type: "paragraph" },
  id: "note",
};
const divider: FormBlockRow = {
  block: { position: "before", type: "divider" },
  id: "divider",
};
const link: FormBlockRow = {
  block: { position: "after", source: "url", type: "bookmark" },
  id: "link",
};

const ids = (rows: readonly { id: string }[]) => rows.map(({ id }) => id);

describe("content rows", () => {
  it("lists blocks around the page content by their position, keeping the stored order", () => {
    expect(ids(contentRows([note, divider, link]))).toEqual([
      "divider",
      PAGE_CONTENT_ROW_ID,
      "note",
      "link",
    ]);
  });

  it("shows the page content alone when no block was added", () => {
    expect(ids(contentRows([]))).toEqual([PAGE_CONTENT_ROW_ID]);
  });

  it("moves a block before the page content when it is dropped above it", () => {
    const [first, pageContent, second, third] = contentRows([
      note,
      divider,
      link,
    ]);
    const reordered = reorderFormBlockRows([first, third, pageContent, second]);
    expect(
      reordered.map(({ block, id }) => [id, block.position, block.type])
    ).toEqual([
      ["divider", "before", "divider"],
      ["link", "before", "bookmark"],
      ["note", "after", "paragraph"],
    ]);
  });

  it("moves every block after the page content when it is dragged to the top", () => {
    const [first, pageContent, ...rest] = contentRows([note, divider, link]);
    expect(
      reorderFormBlockRows([pageContent, first, ...rest]).map(
        ({ block }) => block.position
      )
    ).toEqual(["after", "after", "after"]);
  });

  it("gives each stored block its own row id", () => {
    const rows = formBlockRows([note.block, note.block]);
    expect(rows.map(({ block }) => block)).toEqual([note.block, note.block]);
    expect(new Set(ids(rows)).size).toBe(2);
  });
});

describe("new blocks", () => {
  it.each([
    ["paragraph", { position: "after", text: "", type: "paragraph" }],
    ["image", { position: "after", source: "main-image", type: "image" }],
    ["divider", { position: "after", type: "divider" }],
    ["bookmark", { position: "after", source: "url", type: "bookmark" }],
  ] as const)("starts a %s block after the page content", (type, block) => {
    expect(newFormBlock(type)).toEqual(block);
  });
});

describe("formBlockErrors", () => {
  const errorsFor = (block: NotionFormBlock) =>
    formBlockErrors([{ block, id: "row" }]).get("row");

  it("accepts blocks that need no value", () => {
    expect(formBlockErrors([note, divider, link]).size).toBe(0);
    expect(
      errorsFor({ position: "after", source: "site-icon", type: "image" })
    ).toBeUndefined();
  });

  it.each(["", "  \n ", "a".repeat(2001)])(
    "rejects the paragraph text %j",
    (text) => {
      expect(errorsFor({ position: "after", text, type: "paragraph" })).toBe(
        "テキストを2,000文字以内で入力してください。"
      );
    }
  );

  it.each(["", "http://images.example.com/a.png", "https://localhost/a.png"])(
    "rejects the fixed image URL %j",
    (url) => {
      expect(
        errorsFor({ position: "after", source: "fixed", type: "image", url })
      ).toBe("公開 HTTPS の URL を2,000文字以内で入力してください。");
    }
  );

  it("accepts a fixed link over HTTP and rejects other schemes", () => {
    const linkTo = (url: string) =>
      errorsFor({ position: "after", source: "fixed", type: "bookmark", url });
    expect(linkTo("http://example.com/")).toBeUndefined();
    expect(linkTo("https://example.com/a?b=1")).toBeUndefined();
    expect(linkTo("mailto:a@example.com")).toBe(
      "HTTP(S) の URL を2,000文字以内で入力してください。"
    );
    expect(linkTo("")).toBe(
      "HTTP(S) の URL を2,000文字以内で入力してください。"
    );
  });
});

describe("block summaries", () => {
  it.each<[NotionFormBlock, string]>([
    [{ position: "after", text: "  メモ ", type: "paragraph" }, "メモ"],
    [{ position: "after", text: "", type: "paragraph" }, "未入力"],
    [{ position: "after", source: "main-image", type: "image" }, "メイン画像"],
    [
      {
        position: "after",
        source: "fixed",
        type: "image",
        url: "https://images.example.com/a.png",
      },
      "固定値: https://images.example.com/a.png",
    ],
    [{ position: "after", source: "url", type: "bookmark" }, "ページ URL"],
    [
      { position: "after", source: "fixed", type: "bookmark", url: "" },
      "固定値（未設定）",
    ],
    [{ position: "after", type: "divider" }, ""],
  ])("summarizes %j as %j", (block, summary) => {
    expect(formBlockSummary(block)).toBe(summary);
  });

  it("describes where a block goes and what it holds", () => {
    expect(describeFormBlock(divider.block)).toBe("本文の前に区切り線");
    expect(describeFormBlock(note.block)).toBe("本文の後にテキスト（メモ）");
    expect(describeFormBlock(link.block)).toBe(
      "本文の後にリンク（ブックマーク）（ページ URL）"
    );
  });
});

describe("stored content", () => {
  it("keeps content that only adds blocks", () => {
    expect(
      storedFormContent({ blocks: [divider.block], pageContent: true })
    ).toEqual({ blocks: [divider.block], pageContent: true });
  });

  it("stores no content for the defaults with an empty block list", () => {
    expect(
      storedFormContent({ blocks: [], pageContent: true })
    ).toBeUndefined();
  });

  it("writes the same JSON for equal blocks whatever their key order", () => {
    const reversed: NotionFormBlock = {
      position: "after",
      text: "メモ",
      type: "paragraph",
    };
    expect(JSON.stringify(normalizeFormBlock(reversed))).toBe(
      JSON.stringify(normalizeFormBlock(note.block))
    );
  });
});
