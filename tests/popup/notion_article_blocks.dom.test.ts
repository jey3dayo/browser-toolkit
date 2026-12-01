import { Result } from "@praha/byethrow";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readNotionArticleBlocks } from "@/popup/notion_article_blocks";
import {
  articlePage,
  FILLER,
  representativeArticleHtml,
} from "../fixtures/notionArticleBody";
import { captureBody } from "../helpers/captureArticleBody";
import {
  expectValidBlocks,
  paragraph,
  successValue,
  text,
} from "../helpers/notionBlocks";

afterEach(() => vi.unstubAllGlobals());

function convert(html: string) {
  const content = successValue(readNotionArticleBlocks(captureBody(html)));
  expectValidBlocks(content.blocks);
  return content;
}

function article(inner: string, head = "") {
  return articlePage(
    `<article>${inner}<p>${FILLER}${FILLER}</p></article>`,
    head
  );
}

describe("clipping a representative article", () => {
  it("converts the article body into the expected Notion blocks", () => {
    expect(convert(representativeArticleHtml)).toEqual({
      blocks: [
        {
          heading_1: {
            rich_text: [text("Main "), text("heading", { italic: true })],
          },
          type: "heading_1",
        },
        paragraph(
          text("Intro with "),
          text("bold", { bold: true }),
          text(", "),
          text("italic", { italic: true }),
          text(", "),
          {
            text: {
              content: "a link",
              link: { url: "https://blog.example.com/docs/guide" },
            },
            type: "text",
          },
          text(", "),
          text("inline()", { code: true }),
          text(", "),
          text("removed", { strikethrough: true }),
          text(` and a\nline break. ${FILLER.trim()}`)
        ),
        { heading_2: { rich_text: [text("Section")] }, type: "heading_2" },
        { heading_3: { rich_text: [text("Subsection")] }, type: "heading_3" },
        {
          bulleted_list_item: {
            children: [
              {
                bulleted_list_item: {
                  children: [
                    {
                      numbered_list_item: { rich_text: [text("Three")] },
                      type: "numbered_list_item",
                    },
                  ],
                  rich_text: [text("Two")],
                },
                type: "bulleted_list_item",
              },
            ],
            rich_text: [text("One")],
          },
          type: "bulleted_list_item",
        },
        {
          bulleted_list_item: { rich_text: [text("Sibling")] },
          type: "bulleted_list_item",
        },
        { quote: { rich_text: [text("Quoted words")] }, type: "quote" },
        {
          code: {
            language: "typescript",
            rich_text: [text("const a = 1;\nconst b = 2;")],
          },
          type: "code",
        },
        { divider: {}, type: "divider" },
        {
          image: {
            external: { url: "https://images.example.com/photo.jpg" },
            type: "external",
          },
          type: "image",
        },
        {
          image: {
            caption: [text("Figure "), text("caption", { bold: true })],
            external: { url: "https://images.example.com/figure.png" },
            type: "external",
          },
          type: "image",
        },
      ],
      truncated: false,
    });
  });

  it("keeps navigation, sidebar and footer words out of the blocks", () => {
    const serialized = JSON.stringify(convert(representativeArticleHtml));
    for (const word of ["Navigation words", "Sidebar words", "Footer words"]) {
      expect(serialized).not.toContain(word);
    }
  });
});

describe("body selection", () => {
  it("returns empty when the page has no body of at least 200 characters", () => {
    const snapshot = captureBody(
      articlePage("<article><p>Too short to clip.</p></article>")
    );
    expect(snapshot).toEqual({ nodes: [], truncated: false });
    expect(readNotionArticleBlocks(snapshot)).toEqual(Result.fail("empty"));
  });

  it("reports unavailable when the snapshot does not match the schema", () => {
    expect(readNotionArticleBlocks({ nodes: "x" })).toEqual(
      Result.fail("unavailable")
    );
  });
});

describe("images", () => {
  it("resolves relative image URLs against the base element", () => {
    const { blocks } = convert(
      article(
        '<img src="photo.png" alt="Photo">',
        '<base href="https://cdn.example.com/assets/">'
      )
    );
    expect(blocks[0]).toEqual({
      image: {
        external: { url: "https://cdn.example.com/assets/photo.png" },
        type: "external",
      },
      type: "image",
    });
  });

  it("drops images that Notion cannot fetch as external files", () => {
    const { blocks } = convert(
      article(`
        <img src="http://images.example.com/insecure.png">
        <img src="data:image/png;base64,AAAA">
        <img src="https://192.168.0.1/a.png">
        <img src="https://localhost/a.png">
        <img src="https://images.example.com/ok.png">
      `)
    );
    expect(
      blocks
        .filter((block) => block.type === "image")
        .map((block) => block.image)
    ).toEqual([
      {
        external: { url: "https://images.example.com/ok.png" },
        type: "external",
      },
    ]);
  });

  it("omits tiny images such as emoji and tracking pixels", () => {
    const { blocks } = convert(
      article(
        '<img src="https://images.example.com/emoji.png" width="16" height="16">'
      )
    );
    expect(blocks.map((block) => block.type)).toEqual(["paragraph"]);
  });

  it("splits a paragraph around an image in the middle of the text", () => {
    const { blocks } = convert(
      article(
        '<p>Before <img src="https://images.example.com/mid.png"> after</p>'
      )
    );
    expect(blocks.slice(0, 3)).toEqual([
      paragraph(text("Before")),
      {
        image: {
          external: { url: "https://images.example.com/mid.png" },
          type: "external",
        },
        type: "image",
      },
      paragraph(text("after")),
    ]);
  });
});

describe("links", () => {
  it("removes javascript: and mailto: links while keeping their text", () => {
    const { blocks } = convert(
      article(
        '<p><a href="javascript:alert(1)">script link</a> and <a href="mailto:a@example.com">mail link</a></p>'
      )
    );
    expect(blocks[0]).toEqual(paragraph(text("script link and mail link")));
  });
});

describe("structures", () => {
  it("fits a four-level list into two levels without losing order or text", () => {
    const { blocks } = convert(
      article(
        "<ul><li>L0<ul><li>L1<ul><li>L2<ul><li>L3a</li><li>L3b</li></ul></li></ul></li></ul></li><li>Next</li></ul>"
      )
    );
    const flat = (list: typeof blocks): string[] =>
      list.flatMap((block) =>
        block.type === "bulleted_list_item"
          ? [
              block.bulleted_list_item.rich_text[0].text.content,
              ...flat(block.bulleted_list_item.children ?? []),
            ]
          : []
      );
    expect(flat(blocks)).toEqual(["L0", "L1", "L2", "L3a", "L3b", "Next"]);
    expect(blocks[0]).toMatchObject({
      bulleted_list_item: {
        children: [
          {
            bulleted_list_item: {
              children: [
                { bulleted_list_item: { rich_text: [text("L2")] } },
                { bulleted_list_item: { rich_text: [text("L3a")] } },
                { bulleted_list_item: { rich_text: [text("L3b")] } },
              ],
            },
          },
        ],
      },
    });
  });

  it("turns each table row into a paragraph joined with separators", () => {
    const { blocks } = convert(
      article(
        "<table><caption>Scores</caption><thead><tr><th>Name</th><th>Score</th></tr></thead><tbody><tr><td><b>Ann</b></td><td>10</td></tr><tr><td></td></tr></tbody></table>"
      )
    );
    expect(blocks.slice(0, 3)).toEqual([
      paragraph(text("Scores")),
      paragraph(text("Name | Score")),
      paragraph(text("Ann", { bold: true }), text(" | 10")),
    ]);
  });

  it("keeps text inside unknown elements and drops ruby readings", () => {
    const { blocks } = convert(
      article(
        "<custom-box>Inside custom box</custom-box><p><ruby>漢<rt>kan</rt><rp>(</rp></ruby>字</p>"
      )
    );
    expect(blocks.slice(0, 2)).toEqual([
      paragraph(text("Inside custom box")),
      paragraph(text("漢字")),
    ]);
  });
});

describe("limits", () => {
  it("carries the truncation flag from the page into the content", () => {
    const spans = "<span>x </span>".repeat(5200);
    const content = convert(article(`<p>${spans}</p>`));
    expect(content.truncated).toBe(true);
  });
});
