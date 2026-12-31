import { safeParse } from "valibot";
import { describe, expect, it } from "vite-plus/test";
import {
  NOTION_BLOCK_ARRAY_LIMIT,
  NotionBlocksSchema,
} from "@/schemas/notion_blocks";
import { paragraph, text } from "../helpers/notionBlocks";

const item = (children?: unknown[]) => ({
  bulleted_list_item: {
    ...(children && { children }),
    rich_text: [text("item")],
  },
  type: "bulleted_list_item",
});

function isValid(blocks: unknown): boolean {
  return safeParse(NotionBlocksSchema, blocks).success;
}

describe("NotionBlocksSchema", () => {
  it("accepts every supported block type", () => {
    expect(
      isValid([
        paragraph(
          text("plain"),
          {
            text: { content: "link", link: { url: "https://example.com/" } },
            type: "text",
          },
          text("styled", { bold: true, code: true })
        ),
        { heading_1: { rich_text: [text("h")] }, type: "heading_1" },
        { heading_2: { rich_text: [text("h")] }, type: "heading_2" },
        { heading_3: { rich_text: [text("h")] }, type: "heading_3" },
        item([item()]),
        {
          numbered_list_item: { rich_text: [text("n")] },
          type: "numbered_list_item",
        },
        { quote: { rich_text: [text("q")] }, type: "quote" },
        {
          code: { language: "java/c/c++/c#", rich_text: [text("x")] },
          type: "code",
        },
        { divider: {}, type: "divider" },
        { bookmark: { url: "http://example.com/a?b=1" }, type: "bookmark" },
        {
          image: {
            caption: [text("c")],
            external: { url: "https://images.example.com/a.png" },
            type: "external",
          },
          type: "image",
        },
      ])
    ).toBe(true);
  });

  it.each([
    { url: "javascript:alert(1)" },
    { url: "mailto:a@example.com" },
    { url: "https://user:pass@example.com/" },
    { url: `https://example.com/${"a".repeat(2000)}` },
    { caption: [], url: "https://example.com/" },
    {},
  ])("rejects the bookmark %j", (bookmark) => {
    expect(isValid([{ bookmark, type: "bookmark" }])).toBe(false);
  });

  it("allows any number of top-level blocks", () => {
    expect(
      isValid(Array.from({ length: 250 }, () => paragraph(text("x"))))
    ).toBe(true);
  });

  it("rejects rich text content of 2001 characters and accepts 2000", () => {
    expect(isValid([paragraph(text("a".repeat(2000)))])).toBe(true);
    expect(isValid([paragraph(text("a".repeat(2001)))])).toBe(false);
  });

  it("rejects empty rich text content", () => {
    expect(isValid([paragraph(text(""))])).toBe(false);
  });

  it("rejects more than 100 rich text elements", () => {
    const parts = (count: number) =>
      Array.from({ length: count }, () => text("x"));
    expect(isValid([paragraph(...parts(NOTION_BLOCK_ARRAY_LIMIT))])).toBe(true);
    expect(isValid([paragraph(...parts(NOTION_BLOCK_ARRAY_LIMIT + 1))])).toBe(
      false
    );
  });

  it("rejects more than 100 children and empty children arrays", () => {
    const children = (count: number) =>
      Array.from({ length: count }, () => paragraph(text("x")));
    expect(isValid([item(children(100))])).toBe(true);
    expect(isValid([item(children(101))])).toBe(false);
    expect(isValid([item([])])).toBe(false);
  });

  it("allows two levels of children and rejects a third", () => {
    expect(isValid([item([item([item()])])])).toBe(true);
    expect(isValid([item([item([item([item()])])])])).toBe(false);
  });

  it("rejects unknown keys", () => {
    expect(isValid([{ ...paragraph(text("x")), extra: true }])).toBe(false);
    expect(
      isValid([
        {
          paragraph: { color: "red", rich_text: [text("x")] },
          type: "paragraph",
        },
      ])
    ).toBe(false);
  });

  it("rejects image URLs that are not public https URLs", () => {
    const image = (url: string) => ({
      image: { external: { url }, type: "external" },
      type: "image",
    });
    expect(isValid([image("https://images.example.com/a.png")])).toBe(true);
    expect(isValid([image("http://images.example.com/a.png")])).toBe(false);
    expect(isValid([image("https://192.168.0.1/a.png")])).toBe(false);
  });

  it("rejects unsupported code languages and non-web link URLs", () => {
    expect(
      isValid([
        { code: { language: "klingon", rich_text: [text("x")] }, type: "code" },
      ])
    ).toBe(false);
    expect(
      isValid([
        paragraph({
          text: { content: "x", link: { url: "javascript:alert(1)" } },
          type: "text",
        }),
      ])
    ).toBe(false);
  });
});
