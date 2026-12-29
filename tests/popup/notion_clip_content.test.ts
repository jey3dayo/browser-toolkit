import { Result } from "@praha/byethrow";
import { is } from "valibot";
import { describe, expect, it, vi } from "vite-plus/test";
import {
  clipContentExcerpt,
  type NotionContentState,
  planNotionClipContent,
  readNotionClipContent,
} from "@/popup/panes/notion/notionClipPlan";
import type { NotionForm, NotionFormBlock } from "@/schemas/notion";
import { type NotionBlock, NotionBlocksSchema } from "@/schemas/notion_blocks";

const FORM: NotionForm = {
  clipAction: "webpage-content",
  databaseId: "295ea6a4-eaa8-4aac-836e-70f58b27a4a4",
  dataSourceId: "7a0f31ae-5cca-42d9-9ef5-0235c21b9508",
  defaults: [],
  detectExistingPages: false,
  id: "b7c65d60-0c76-4482-b715-2a42e98070fe",
  revision: 1,
  schemaVersion: 2,
};
const NOTE = "（途中まで）";
const IMAGE_URL = "https://images.example.com/main.jpg";
const PAGE_URL = "https://news.example.com/articles/1";

function paragraph(text: string): NotionBlock {
  return {
    paragraph: { rich_text: [{ text: { content: text }, type: "text" }] },
    type: "paragraph",
  };
}

const BODY = [paragraph("一段落目"), paragraph("二段落目")];
const READY: NotionContentState = {
  blocks: BODY,
  status: "ready",
  truncated: false,
};

function plan(
  overrides: Partial<Parameters<typeof planNotionClipContent>[0]> = {}
) {
  return planNotionClipContent({
    action: "webpage-content",
    form: FORM,
    images: { "main-image": IMAGE_URL },
    pageUrl: PAGE_URL,
    state: READY,
    truncationNote: NOTE,
    ...overrides,
  });
}

describe("planNotionClipContent", () => {
  it("sends nothing for a Bookmark clip even when the body was already read", () => {
    expect(
      plan({
        action: "bookmark",
        form: {
          ...FORM,
          content: { imageSource: "main-image" },
        },
      })
    ).toEqual({
      blocked: false,
      blocks: [],
      blocksOmitted: 0,
      imageOmitted: false,
      needsBody: false,
      truncated: false,
    });
  });

  it("places the content image before the body", () => {
    const result = plan({
      form: {
        ...FORM,
        content: { imageSource: "main-image" },
      },
    });
    expect(result.blocks).toEqual([
      {
        image: { external: { url: IMAGE_URL }, type: "external" },
        type: "image",
      },
      ...BODY,
    ]);
    expect(result.imageOmitted).toBe(false);
    expect(is(NotionBlocksSchema, result.blocks)).toBe(true);
  });

  it("uses the body alone when the form has no content settings", () => {
    const result = plan();
    expect(result.blocks).toEqual(BODY);
    expect(result.imageOmitted).toBe(false);
    expect(result.needsBody).toBe(true);
  });

  it.each([
    { images: {}, name: "is absent from the article" },
    {
      images: { "main-image": "http://images.example.com/a.jpg" },
      name: "is not HTTPS",
    },
    {
      images: { "main-image": "https://192.168.0.1/a.jpg" },
      name: "is on a private address",
    },
    { images: { "site-icon": IMAGE_URL }, name: "belongs to another source" },
  ])("omits the image and says so when it $name", ({ images }) => {
    const result = plan({
      form: {
        ...FORM,
        content: { imageSource: "main-image" },
      },
      images,
    });
    expect(result.blocks).toEqual(BODY);
    expect(result.imageOmitted).toBe(true);
  });

  it("ends a truncated body with an italic note", () => {
    const result = plan({
      state: { blocks: BODY, status: "ready", truncated: true },
    });
    expect(result.truncated).toBe(true);
    expect(result.blocks.slice(0, 2)).toEqual(BODY);
    expect(result.blocks.at(-1)).toEqual({
      paragraph: {
        rich_text: [
          {
            annotations: { italic: true },
            text: { content: NOTE },
            type: "text",
          },
        ],
      },
      type: "paragraph",
    });
    expect(is(NotionBlocksSchema, result.blocks)).toBe(true);
  });

  describe("added blocks", () => {
    const FIXED_IMAGE = "https://images.example.com/banner.png";
    const withBlocks = (
      blocks: NotionFormBlock[],
      overrides: Partial<Parameters<typeof planNotionClipContent>[0]> = {}
    ) =>
      plan({
        form: { ...FORM, content: { blocks } },
        ...overrides,
      });
    const divider: NotionBlock = { divider: {}, type: "divider" };
    const image = (url: string): NotionBlock => ({
      image: { external: { url }, type: "external" },
      type: "image",
    });

    it("places blocks before and after the body in their stored order", () => {
      const result = withBlocks([
        { position: "after", text: "出典メモ", type: "paragraph" },
        { position: "before", type: "divider" },
        { position: "after", source: "url", type: "bookmark" },
        { position: "before", source: "main-image", type: "image" },
      ]);
      expect(result.blocks).toEqual([
        divider,
        image(IMAGE_URL),
        ...BODY,
        paragraph("出典メモ"),
        { bookmark: { url: PAGE_URL }, type: "bookmark" },
      ]);
      expect(result.blocksOmitted).toBe(0);
      expect(is(NotionBlocksSchema, result.blocks)).toBe(true);
    });

    it("keeps the content image first and the truncation note right after the body", () => {
      const result = plan({
        form: {
          ...FORM,
          content: {
            blocks: [
              { position: "before", type: "divider" },
              { position: "after", text: "末尾", type: "paragraph" },
            ],
            imageSource: "main-image",
          },
        },
        state: { blocks: BODY, status: "ready", truncated: true },
      });
      expect(result.blocks[0]).toEqual(image(IMAGE_URL));
      expect(result.blocks[1]).toEqual(divider);
      expect(result.blocks.slice(2, 4)).toEqual(BODY);
      expect(result.blocks.at(-2)).toMatchObject({
        paragraph: { rich_text: [{ text: { content: NOTE } }] },
      });
      expect(result.blocks.at(-1)).toEqual(paragraph("末尾"));
    });

    it("uses fixed URLs as they are", () => {
      const result = withBlocks(
        [
          {
            position: "after",
            source: "fixed",
            type: "image",
            url: FIXED_IMAGE,
          },
          {
            position: "after",
            source: "fixed",
            type: "bookmark",
            url: "http://example.com/reference",
          },
        ],
        { images: {}, pageUrl: "" }
      );
      expect(result.blocks.slice(BODY.length)).toEqual([
        image(FIXED_IMAGE),
        { bookmark: { url: "http://example.com/reference" }, type: "bookmark" },
      ]);
      expect(result.blocksOmitted).toBe(0);
    });

    it("links the URL edited for this clip", () => {
      const edited = "https://news.example.com/articles/1?ref=edited";
      const result = withBlocks(
        [{ position: "before", source: "url", type: "bookmark" }],
        {
          pageUrl: edited,
        }
      );
      expect(result.blocks[0]).toEqual({
        bookmark: { url: edited },
        type: "bookmark",
      });
    });

    it("omits and counts invalid fixed URLs while keeping the rest of the clip", () => {
      const result = withBlocks([
        {
          position: "before",
          source: "fixed",
          type: "image",
          url: "https://127.0.0.1/cover.jpg",
        },
        {
          position: "after",
          source: "fixed",
          type: "image",
          url: "http://images.example.com/cover.jpg",
        },
        {
          position: "after",
          source: "fixed",
          type: "bookmark",
          url: "chrome://extensions",
        },
        { position: "after", type: "divider" },
      ]);

      expect(result.blocks).toEqual([...BODY, divider]);
      expect(result.blocksOmitted).toBe(3);
    });

    it.each([
      {
        block: { position: "after", source: "site-icon", type: "image" },
        name: "an image the page does not have",
      },
      {
        block: { position: "after", source: "main-image", type: "image" },
        images: { "main-image": "http://images.example.com/a.jpg" },
        name: "an image that is not public HTTPS",
      },
      {
        block: { position: "after", source: "url", type: "bookmark" },
        name: "a link while the page URL is not a web URL",
        pageUrl: "chrome://extensions",
      },
    ] as const)("omits $name and counts it", ({ block, images, pageUrl }) => {
      const result = withBlocks(
        [block, { position: "after", type: "divider" }],
        {
          ...(images && { images }),
          ...(pageUrl && { pageUrl }),
        }
      );
      expect(result.blocks).toEqual([...BODY, divider]);
      expect(result.blocksOmitted).toBe(1);
      expect(result.imageOmitted).toBe(false);
    });

    it("sends none of them for a Bookmark clip", () => {
      expect(
        withBlocks([{ position: "after", type: "divider" }], {
          action: "bookmark",
        }).blocks
      ).toEqual([]);
    });

    it("adds them when a Bookmark form is switched to Save Webpage for one clip", () => {
      const result = plan({
        form: {
          ...FORM,
          clipAction: "bookmark",
          content: {
            blocks: [{ position: "after", type: "divider" }],
          },
        },
      });
      expect(result.blocks).toEqual([...BODY, divider]);
    });

    it("still blocks saving while the needed body is missing", () => {
      const result = withBlocks([{ position: "before", type: "divider" }], {
        state: { reason: "empty", status: "failed" },
      });
      expect(result.blocked).toBe(true);
    });
  });

  it.each<NotionContentState>([
    { status: "idle" },
    { status: "loading" },
    { reason: "empty", status: "failed" },
    { reason: "unavailable", status: "failed" },
    { reason: "tab-changed", status: "failed" },
  ])("blocks saving while the needed body is $status", (state) => {
    expect(plan({ state }).blocked).toBe(true);
  });
});

function ready(blocks: NotionBlock[], truncated = false): NotionContentState {
  return { blocks, status: "ready", truncated };
}

function heading(text: string): NotionBlock {
  return {
    heading_2: { rich_text: [{ text: { content: text }, type: "text" }] },
    type: "heading_2",
  };
}

describe("clipContentExcerpt", () => {
  it("uses the first paragraph of the body", () => {
    expect(clipContentExcerpt(READY)).toBe("一段落目");
  });

  it("skips headings and other blocks that are not paragraphs", () => {
    expect(
      clipContentExcerpt(
        ready([
          heading("見出し"),
          { divider: {}, type: "divider" },
          paragraph("本文"),
        ])
      )
    ).toBe("本文");
  });

  it("skips a paragraph that is only whitespace", () => {
    expect(
      clipContentExcerpt(
        ready([paragraph(" \n\u3000 "), paragraph("次の段落")])
      )
    ).toBe("次の段落");
  });

  it("joins the segments of a paragraph and folds line breaks into spaces", () => {
    expect(
      clipContentExcerpt(
        ready([
          {
            paragraph: {
              rich_text: [
                { text: { content: "一行目\n\n  二行目 " }, type: "text" },
                {
                  annotations: { bold: true },
                  text: { content: "太字" },
                  type: "text",
                },
              ],
            },
            type: "paragraph",
          },
        ])
      )
    ).toBe("一行目 二行目 太字");
  });

  it("is undefined when the body has no paragraph", () => {
    expect(clipContentExcerpt(ready([heading("見出しだけ")]))).toBeUndefined();
    expect(clipContentExcerpt(ready([]))).toBeUndefined();
  });

  it.each([
    { status: "idle" },
    { status: "loading" },
    { reason: "empty", status: "failed" },
  ] satisfies NotionContentState[])(
    "is undefined while the body is $status",
    (state) => {
      expect(clipContentExcerpt(state)).toBeUndefined();
    }
  );

  it("drops zero-width spaces so that they cannot hide a long paragraph from the cut", () => {
    const spaces = "\u200B".repeat(598);
    expect(clipContentExcerpt(ready([paragraph(`前${spaces}後`)]))).toBe(
      "前後"
    );
    expect(clipContentExcerpt(ready([paragraph("字\u200B".repeat(700))]))).toBe(
      "字".repeat(600)
    );
  });

  it("drops zero-width characters that stand alone, including next to a space", () => {
    expect(
      clipContentExcerpt(ready([paragraph("a\u2060\uFEFF\u200Cb c")]))
    ).toBe("ab c");
    expect(clipContentExcerpt(ready([paragraph("a \u200D b")]))).toBe("a b");
    expect(
      clipContentExcerpt(ready([paragraph("\u200B\u200D"), paragraph("次")]))
    ).toBe("次");
  });

  it.each([
    { name: "a joined family emoji", text: "👨‍👩‍👧‍👦" },
    { name: "a joined emoji with a skin tone", text: "👩🏽‍💻" },
    { name: "a flag", text: "🇯🇵" },
    { name: "a combining mark", text: "e\u0301" },
  ])("keeps $name when zero-width spaces are dropped around it", ({ text }) => {
    expect(
      clipContentExcerpt(ready([paragraph(`\u200B${text}\u200B\u2060`)]))
    ).toBe(text);
  });

  it.each([
    { name: "a ZWNJ inside a Persian word", text: "می\u200Cروم" },
    { name: "a ZWJ inside a Devanagari conjunct", text: "क्\u200Dष" },
  ])("keeps $name that is attached to a letter", ({ text }) => {
    expect(clipContentExcerpt(ready([paragraph(`\u200B${text}\u200B`)]))).toBe(
      text
    );
  });

  it("keeps markup characters as plain text", () => {
    expect(
      clipContentExcerpt(ready([paragraph("<b>強調</b> & <script>")]))
    ).toBe("<b>強調</b> & <script>");
  });

  it.each([
    { name: "an emoji", unit: "😀" },
    { name: "a joined family emoji", unit: "👨‍👩‍👧‍👦" },
    { name: "a flag", unit: "🇯🇵" },
    { name: "a combining mark", unit: "e\u0301" },
    { name: "a Japanese character", unit: "字" },
  ])(
    "cuts a very long paragraph at 600 graphemes without splitting $name and adds no marker",
    ({ unit }) => {
      expect(clipContentExcerpt(ready([paragraph(unit.repeat(700))]))).toBe(
        unit.repeat(600)
      );
    }
  );

  it("keeps a paragraph of exactly the limit whole", () => {
    expect(clipContentExcerpt(ready([paragraph("字".repeat(600))]))).toBe(
      "字".repeat(600)
    );
    expect(clipContentExcerpt(ready([paragraph("👨‍👩‍👧‍👦".repeat(600))]))).toBe(
      "👨‍👩‍👧‍👦".repeat(600)
    );
  });

  it("does not use the truncation note as an excerpt", () => {
    const state = ready([heading("見出しだけ")], true);
    expect(clipContentExcerpt(state)).toBeUndefined();
    expect(plan({ state }).blocks.at(-1)?.type).toBe("paragraph");
  });
});

describe("readNotionClipContent", () => {
  it("returns the blocks and whether they were truncated", async () => {
    const readNotionArticleContent = vi.fn(async () =>
      Result.succeed({ blocks: BODY, truncated: true })
    );
    await expect(
      readNotionClipContent(
        { readNotionArticleContent },
        { id: 3, url: "https://example.test/a" }
      )
    ).resolves.toEqual({ blocks: BODY, status: "ready", truncated: true });
    expect(readNotionArticleContent).toHaveBeenCalledWith({
      id: 3,
      url: "https://example.test/a",
    });
  });

  it.each(["tab-changed", "unavailable", "empty"] as const)(
    "reports a %s failure",
    async (reason) => {
      await expect(
        readNotionClipContent(
          { readNotionArticleContent: async () => Result.fail(reason) },
          { id: 3, url: "https://example.test/a" }
        )
      ).resolves.toEqual({ reason, status: "failed" });
    }
  );

  it.each([{ id: undefined, url: "https://example.test/a" }, { id: 3 }])(
    "does not read without a tab id and URL",
    async (tab) => {
      const readNotionArticleContent = vi.fn();
      await expect(
        readNotionClipContent({ readNotionArticleContent }, tab)
      ).resolves.toEqual({
        reason: "unavailable",
        status: "failed",
      });
      expect(readNotionArticleContent).not.toHaveBeenCalled();
    }
  );

  it("treats a rejected read as unavailable", async () => {
    await expect(
      readNotionClipContent(
        {
          readNotionArticleContent: () =>
            Promise.reject(new Error("injection failed")),
        },
        { id: 3, url: "https://example.test/a" }
      )
    ).resolves.toEqual({ reason: "unavailable", status: "failed" });
  });
});
