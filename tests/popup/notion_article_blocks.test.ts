import { Result } from "@praha/byethrow";
import { describe, expect, it } from "vite-plus/test";
import { readNotionArticleBlocks } from "@/popup/notion_article_blocks";
import type { NotionBlock } from "@/schemas/notion_blocks";
import {
  el,
  expectValidBlocks,
  flattenText,
  paragraph,
  snapshot,
  successValue,
  text,
} from "../helpers/notionBlocks";

function blocksOf(...nodes: Parameters<typeof snapshot>[0]) {
  const { blocks } = successValue(readNotionArticleBlocks(snapshot(nodes)));
  expectValidBlocks(blocks);
  return blocks;
}

function paragraphTexts(blocks: NotionBlock[]): string[] {
  return blocks.map((block) =>
    block.type === "paragraph" ? flattenText(block.paragraph.rich_text) : ""
  );
}

function alternating(count: number) {
  return Array.from({ length: count }, (_, index) =>
    el(index % 2 === 0 ? "b" : "i", [`s${index}`])
  );
}

describe("readNotionArticleBlocks results", () => {
  it("reports unavailable for a snapshot that does not match the schema", () => {
    expect(readNotionArticleBlocks(null)).toEqual(Result.fail("unavailable"));
    expect(
      readNotionArticleBlocks({
        nodes: [{ children: [], tag: 1 }],
        truncated: false,
      })
    ).toEqual(Result.fail("unavailable"));
  });

  it("reports empty when no node produces a block", () => {
    expect(readNotionArticleBlocks(snapshot([el("div", ["  "])]))).toEqual(
      Result.fail("empty")
    );
  });

  it("passes the truncation flag through", () => {
    expect(
      successValue(readNotionArticleBlocks(snapshot([el("p", ["x"])], true)))
        .truncated
    ).toBe(true);
  });
});

describe("whitespace and inline text", () => {
  it("collapses whitespace and trims paragraph edges", () => {
    expect(
      blocksOf(el("p", ["  a \n\t b  ", el("b", [" c "]), " d  "]))
    ).toEqual([paragraph(text("a b "), text("c ", { bold: true }), text("d"))]);
  });

  it("removes spaces around line breaks and at paragraph edges", () => {
    expect(
      blocksOf(el("p", [el("br"), "a ", el("br"), " b", el("br")]))
    ).toEqual([paragraph(text("a\nb"))]);
  });

  it("merges adjacent fragments that share formatting", () => {
    expect(
      blocksOf(el("p", [el("b", ["a"]), el("strong", ["b"]), "c"]))
    ).toEqual([paragraph(text("ab", { bold: true }), text("c"))]);
  });

  it("combines nested formatting", () => {
    expect(
      blocksOf(el("p", [el("b", [el("i", [el("code", ["x"])])])]))
    ).toEqual([paragraph(text("x", { bold: true, code: true, italic: true }))]);
  });

  it("flattens blocks inside inline elements with line breaks around them", () => {
    const href = "https://example.com/card";
    expect(
      blocksOf(
        el("a", [el("div", ["Title"]), el("div", ["Subtitle"])], { href })
      )
    ).toEqual([
      {
        paragraph: {
          rich_text: [
            {
              text: { content: "Title\nSubtitle", link: { url: href } },
              type: "text",
            },
          ],
        },
        type: "paragraph",
      },
    ]);
  });

  it("removes links that Notion rejects but keeps the text", () => {
    const tooLong = `https://example.com/${"a".repeat(2000)}`;
    expect(
      blocksOf(
        el("p", [
          el("a", ["long"], { href: tooLong }),
          " ",
          el("a", ["js"], { href: "javascript:void(0)" }),
        ])
      )
    ).toEqual([paragraph(text("long js"))]);
  });

  it("converts an image inside a link into an image block", () => {
    const src = "https://images.example.com/a.png";
    expect(
      blocksOf(
        el("a", [el("img", [], { src })], { href: "https://example.com/" })
      )
    ).toEqual([
      { image: { external: { url: src }, type: "external" }, type: "image" },
    ]);
  });
});

describe("text splitting", () => {
  it("splits text over 2000 characters and rejoins to the original", () => {
    const original = "a".repeat(4500);
    const [block] = blocksOf(el("p", [original]));
    if (block.type !== "paragraph") {
      throw new Error("expected paragraph");
    }
    const parts = block.paragraph.rich_text.map((part) => part.text.content);
    expect(parts.every((part) => part.length <= 2000)).toBe(true);
    expect(parts.join("")).toBe(original);
  });

  it("never cuts a surrogate pair when splitting", () => {
    const original = `a${"😀".repeat(2500)}`;
    const [block] = blocksOf(el("p", [original]));
    if (block.type !== "paragraph") {
      throw new Error("expected paragraph");
    }
    const parts = block.paragraph.rich_text.map((part) => part.text.content);
    expect(parts.length).toBeGreaterThan(1);
    for (const part of parts) {
      expect(part.length).toBeLessThanOrEqual(2000);
      expect(() => encodeURIComponent(part)).not.toThrow();
    }
    expect(parts.join("")).toBe(original);
  });
});

describe("code blocks", () => {
  it("normalizes language aliases and falls back to plain text", () => {
    const languages = [
      "JS",
      "tsx",
      "golang",
      "cpp",
      "dockerfile",
      "klingon",
      "TypeScript",
    ].map((language) => el("pre", ["x"], { language }));
    const noLanguage = el("pre", ["x"]);
    expect(
      blocksOf(...languages, noLanguage).map((block) =>
        block.type === "code" ? block.code.language : block.type
      )
    ).toEqual([
      "javascript",
      "typescript",
      "go",
      "c++",
      "docker",
      "plain text",
      "typescript",
      "plain text",
    ]);
  });

  it("drops empty code and trailing newlines", () => {
    expect(blocksOf(el("pre", ["\n\n"]), el("pre", ["a\r\nb\n\n"]))).toEqual([
      {
        code: { language: "plain text", rich_text: [text("a\nb")] },
        type: "code",
      },
    ]);
  });

  it("splits code over 200,000 characters into several code blocks", () => {
    const original = "x".repeat(250_000);
    const blocks = blocksOf(el("pre", [original], { language: "ts" }));
    expect(blocks.length).toBeGreaterThan(1);
    const joined = blocks
      .map((block) => {
        if (block.type !== "code") {
          throw new Error("expected code");
        }
        expect(block.code.language).toBe("typescript");
        return flattenText(block.code.rich_text);
      })
      .join("");
    expect(joined).toBe(original);
  });
});

describe("headings, lists and quotes", () => {
  it("maps h4 to h6 to heading_3 and keeps the other content of a heading", () => {
    expect(
      blocksOf(
        el("h5", ["Title"]),
        el("h2", [el("div", ["Head"]), el("pre", ["code"])])
      ).map((block) => block.type)
    ).toEqual(["heading_3", "heading_2", "code"]);
  });

  it("uses the first paragraph of a list item as its text and the rest as children", () => {
    expect(
      blocksOf(
        el("ol", [el("li", ["First", el("p", ["Extra"])]), "stray", el("li")])
      )
    ).toEqual([
      {
        numbered_list_item: {
          children: [paragraph(text("Extra"))],
          rich_text: [text("First")],
        },
        type: "numbered_list_item",
      },
      paragraph(text("stray")),
    ]);
  });

  it("gives a list item that starts with a non-paragraph an empty text", () => {
    const [block] = blocksOf(el("ul", [el("li", [el("pre", ["code"])])]));
    expect(block).toMatchObject({
      bulleted_list_item: { children: [{ type: "code" }], rich_text: [] },
    });
  });

  it("converts blockquotes with nested content", () => {
    expect(
      blocksOf(el("blockquote", [el("p", ["Quote"]), el("p", ["More"])]))
    ).toEqual([
      {
        quote: {
          children: [paragraph(text("More"))],
          rich_text: [text("Quote")],
        },
        type: "quote",
      },
    ]);
  });
});

describe("API limits", () => {
  it("splits a paragraph with more than 100 rich text elements", () => {
    const blocks = blocksOf(el("p", alternating(150)));
    expect(blocks.map((block) => block.type)).toEqual([
      "paragraph",
      "paragraph",
    ]);
    expect(paragraphTexts(blocks).join("")).toBe(
      Array.from({ length: 150 }, (_, index) => `s${index}`).join("")
    );
  });

  it("moves the overflow of a heading into following paragraphs", () => {
    expect(
      blocksOf(el("h1", alternating(150))).map((block) => block.type)
    ).toEqual(["heading_1", "paragraph"]);
  });

  it("moves the overflow of a list item into its first child paragraph", () => {
    const [item] = blocksOf(el("ul", [el("li", alternating(150))]));
    expect(item).toMatchObject({
      bulleted_list_item: {
        children: [
          { paragraph: { rich_text: { length: 50 } }, type: "paragraph" },
        ],
        rich_text: { length: 100 },
      },
    });
  });

  it("truncates an image caption to 100 rich text elements", () => {
    const [image] = blocksOf(
      el("figure", [
        el("img", [], { src: "https://images.example.com/a.png" }),
        el("figcaption", alternating(150)),
      ])
    );
    expect(image).toMatchObject({
      image: { caption: { length: 100 } },
      type: "image",
    });
  });

  it("turns a caption without an image into a paragraph", () => {
    expect(
      blocksOf(el("figure", [el("figcaption", ["Only caption"])]))
    ).toEqual([paragraph(text("Only caption"))]);
  });

  it("lifts children beyond 100 into siblings after the parent", () => {
    const items = Array.from({ length: 150 }, (_, index) =>
      el("p", [`c${index}`])
    );
    const blocks = blocksOf(el("blockquote", [el("p", ["parent"]), ...items]));
    expect(blocks).toHaveLength(1 + 50);
    expect(blocks[0]).toMatchObject({ quote: { children: { length: 100 } } });
    expect(paragraphTexts(blocks.slice(1))).toEqual(
      Array.from({ length: 50 }, (_, index) => `c${100 + index}`)
    );
  });

  it("does not leave an empty item behind when a third-level item only wraps a list", () => {
    const blocks = blocksOf(
      el("ul", [
        el("li", [
          "a",
          el("ul", [
            el("li", [
              "b",
              el("ul", [el("li", [el("ul", [el("li", ["d"])])])]),
            ]),
          ]),
        ]),
      ])
    );
    expect(blocks).toMatchObject([
      {
        bulleted_list_item: {
          children: [
            {
              bulleted_list_item: {
                children: [{ bulleted_list_item: { rich_text: [text("d")] } }],
                rich_text: [text("b")],
              },
            },
          ],
        },
      },
    ]);
  });

  it("lifts the children of a third-level item beside it", () => {
    const blocks = blocksOf(
      el("ul", [
        el("li", [
          "a",
          el("ul", [
            el("li", [
              "b",
              el("ul", [el("li", ["c", el("ul", [el("li", ["d"])])])]),
            ]),
          ]),
        ]),
      ])
    );
    expect(blocks).toEqual([
      {
        bulleted_list_item: {
          children: [
            {
              bulleted_list_item: {
                children: [
                  {
                    bulleted_list_item: { rich_text: [text("c")] },
                    type: "bulleted_list_item",
                  },
                  {
                    bulleted_list_item: { rich_text: [text("d")] },
                    type: "bulleted_list_item",
                  },
                ],
                rich_text: [text("b")],
              },
              type: "bulleted_list_item",
            },
          ],
          rich_text: [text("a")],
        },
        type: "bulleted_list_item",
      },
    ]);
  });
});
