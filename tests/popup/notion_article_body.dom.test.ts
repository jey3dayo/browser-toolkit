import { runInNewContext } from "node:vm";
import { JSDOM } from "jsdom";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { readNotionArticleBlocks } from "@/popup/notion_article_blocks";
import { captureNotionArticleBody } from "@/popup/notion_article_body";
import {
  articlePage,
  FILLER,
  representativeArticleHtml,
} from "../fixtures/notionArticleBody";
import { BODY_PAGE_URL, captureBody } from "../helpers/captureArticleBody";

afterEach(() => vi.unstubAllGlobals());

const LONG = FILLER.repeat(2);
const X_ONLY_CHILDREN = /"children":\["(x+)"\]/u;

function serialized(html: string): string {
  return JSON.stringify(captureBody(html));
}

describe("captureNotionArticleBody", () => {
  it("returns null when the page URL differs from the expected URL", () => {
    const page = new JSDOM(representativeArticleHtml, { url: BODY_PAGE_URL });
    vi.stubGlobal("document", page.window.document);
    vi.stubGlobal("location", page.window.location);
    expect(
      captureNotionArticleBody("https://blog.example.com/other")
    ).toBeNull();
  });

  it("returns no nodes when the body is shorter than 200 characters", () => {
    expect(
      captureBody(articlePage("<article><p>Short.</p></article>"))
    ).toEqual({
      nodes: [],
      truncated: false,
    });
  });

  it("returns no nodes when the page has no body element content", () => {
    expect(captureBody("<!doctype html><html></html>")).toEqual({
      nodes: [],
      truncated: false,
    });
  });
});

describe("candidate selection", () => {
  it("prefers itemprop articleBody over article", () => {
    const html = articlePage(`
      <article><p>ARTICLE ${LONG}${LONG}</p>
        <div itemprop="articleBody"><p>ITEMPROP ${LONG}</p></div>
      </article>`);
    const output = serialized(html);
    expect(output).toContain("ITEMPROP");
    expect(output).not.toContain("ARTICLE");
  });

  it("falls back to main when there is no article", () => {
    const output = serialized(
      articlePage(`<div>OUTSIDE ${LONG}</div><main><p>MAIN ${LONG}</p></main>`)
    );
    expect(output).toContain("MAIN");
    expect(output).not.toContain("OUTSIDE");
  });

  it("skips an article that is shorter than the minimum and uses main", () => {
    const output = serialized(
      articlePage(
        `<article>SHORT TEASER</article><main><p>MAIN ${LONG}</p></main>`
      )
    );
    expect(output).toContain("MAIN");
    expect(output).not.toContain("SHORT TEASER");
  });

  it("picks the densest paragraph container in pages made of plain divs", () => {
    const paragraphs = [1, 2, 3, 4]
      .map((index) => `<p>Paragraph ${index}. ${FILLER}</p>`)
      .join("");
    const output = serialized(
      articlePage(`
        <div class="wrap">
          <div class="side"><p>Short side paragraph with thirty chars.</p></div>
          <div class="post">${paragraphs}</div>
        </div>`)
    );
    expect(output).toContain("Paragraph 4.");
    expect(output).not.toContain("Short side paragraph");
  });
});

describe("excluded content", () => {
  it("ignores hidden, aria-hidden, display:none, script and landmark content", () => {
    const output = serialized(
      articlePage(`<article>
        <p>VISIBLE ${LONG}</p>
        <p hidden>HIDDEN ATTRIBUTE</p>
        <p aria-hidden="true">ARIA HIDDEN</p>
        <p style="display:none">DISPLAY NONE</p>
        <p style="visibility:hidden">VISIBILITY HIDDEN</p>
        <script>var SCRIPT_BODY = 1;</script>
        <div role="navigation">ROLE NAVIGATION</div>
        <div role="complementary">ROLE COMPLEMENTARY</div>
        <button>BUTTON LABEL</button>
      </article>`)
    );
    expect(output).toContain("VISIBLE");
    for (const word of [
      "HIDDEN ATTRIBUTE",
      "ARIA HIDDEN",
      "DISPLAY NONE",
      "VISIBILITY HIDDEN",
      "SCRIPT_BODY",
      "ROLE NAVIGATION",
      "ROLE COMPLEMENTARY",
      "BUTTON LABEL",
    ]) {
      expect(output).not.toContain(word);
    }
  });

  it("does not count hidden text toward the body length", () => {
    const html = articlePage(
      `<article><p>Visible but brief.</p><p hidden>${LONG}</p></article>`
    );
    expect(captureBody(html)).toEqual({ nodes: [], truncated: false });
  });
});

describe("serialization", () => {
  it("resolves link and image URLs and records the code language", () => {
    const snapshot = captureBody(
      articlePage(
        `<base href="https://cdn.example.com/dir/"><article>
          <p>${LONG}<a href="page">link</a><a>no href</a><img src="a.png"></p>
          <pre class="lang-rb">puts 1</pre>
          <pre><code class="language-py hljs">print(1)</code></pre>
        </article>`
      )
    );
    const output = JSON.stringify(snapshot);
    expect(output).toContain('"href":"https://cdn.example.com/dir/page"');
    expect(output).toContain('"src":"https://cdn.example.com/dir/a.png"');
    expect(output).toContain('"language":"rb"');
    expect(output).toContain('"language":"py"');
    expect(output.match(/"href"/gu)).toHaveLength(1);
  });

  it("keeps hidden and excluded content out of code text", () => {
    const output = serialized(
      articlePage(
        `<article><p>${LONG}</p><pre><code>const a = 1;</code><button>Copy</button><span hidden>secret</span></pre></article>`
      )
    );
    expect(output).toContain('"children":["const a = 1;"]');
  });

  it("turns br elements inside pre into newlines", () => {
    const snapshot = captureBody(
      articlePage(
        `<article><p>${LONG}</p><pre>const a = 1;<br>const b = 2;</pre></article>`
      )
    );
    expect(JSON.stringify(snapshot)).toContain(
      JSON.stringify(["const a = 1;\nconst b = 2;"])
    );
    const result = readNotionArticleBlocks(snapshot);
    expect(result).toMatchObject({
      value: {
        blocks: expect.arrayContaining([
          {
            code: {
              language: "plain text",
              rich_text: [
                {
                  text: { content: "const a = 1;\nconst b = 2;" },
                  type: "text",
                },
              ],
            },
            type: "code",
          },
        ]),
      },
    });
  });

  it("bounds the text read from a pre with thousands of descendants", () => {
    const snapshot = captureBody(
      articlePage(
        `<article><p>${LONG}</p><pre>${"<span>x</span>".repeat(5100)}</pre></article>`
      )
    );
    expect(snapshot?.truncated).toBe(true);
    const text = JSON.stringify(snapshot).match(X_ONLY_CHILDREN)?.[1];
    expect(text?.length).toBeLessThan(5100);
    expect(text?.length).toBeGreaterThan(0);
  });

  it("skips pre descendants nested deeper than 40 levels and reports truncation", () => {
    const deep = `${"<span>".repeat(60)}DEEP CODE${"</span>".repeat(60)}`;
    const snapshot = captureBody(
      articlePage(`<article><p>${LONG}</p><pre>top ${deep}</pre></article>`)
    );
    const output = JSON.stringify(snapshot);
    expect(snapshot?.truncated).toBe(true);
    expect(output).toContain('"children":["top "]');
    expect(output).not.toContain("DEEP CODE");
  });

  it("survives a DOM nested thousands of levels deep and reports truncation", () => {
    const snapshot = captureBody(
      articlePage(`<article><p>${LONG}</p></article>`),
      BODY_PAGE_URL,
      {
        alwaysVisible: true,
        prepare: (document) => {
          let node = document.querySelector("article");
          for (let depth = 0; depth < 6000 && node; depth += 1) {
            const child = document.createElement("div");
            node.append(child);
            node = child;
          }
          node?.append("DEEPEST TEXT");
        },
      }
    );
    const output = JSON.stringify(snapshot);
    expect(snapshot?.truncated).toBe(true);
    expect(output).toContain("This filler sentence");
    expect(output).not.toContain("DEEPEST TEXT");
  });

  it("reports truncation when the page has more nodes than the scan budget", () => {
    const snapshot = captureBody(
      articlePage(`<article><p>${LONG}</p></article>`),
      BODY_PAGE_URL,
      {
        alwaysVisible: true,
        prepare: (document) => {
          const filler = document.createDocumentFragment();
          for (let index = 0; index < 100_500; index += 1) {
            filler.append(document.createElement("i"));
          }
          document.body.append(filler);
        },
      }
    );
    expect(snapshot?.truncated).toBe(true);
    expect(JSON.stringify(snapshot)).toContain("This filler sentence");
  });

  it("reports truncation when the page has more text than the scan budget", () => {
    const snapshot = captureBody(
      articlePage(`<article><p>${LONG}</p></article>`),
      BODY_PAGE_URL,
      {
        alwaysVisible: true,
        prepare: (document) => {
          const block = document.createElement("div");
          block.append("y".repeat(2_500_000));
          document.body.append(block);
        },
      }
    );
    expect(snapshot?.truncated).toBe(true);
    expect(JSON.stringify(snapshot)).toContain("This filler sentence");
  });

  it("omits images that are 1 to 39 pixels on a side", () => {
    const output = serialized(
      articlePage(
        `<article><p>${LONG}</p>
          <img src="https://i.example.com/tiny.png" width="16" height="16">
          <img src="https://i.example.com/narrow.png" width="39" height="400">
          <img src="https://i.example.com/ok.png" width="40" height="40">
        </article>`
      )
    );
    expect(output).not.toContain("tiny.png");
    expect(output).not.toContain("narrow.png");
    expect(output).toContain("ok.png");
  });

  it("marks the snapshot truncated when it exceeds the node limit", () => {
    const snapshot = captureBody(
      articlePage(
        `<article><p>${LONG}</p>${"<span>x</span>".repeat(5200)}</article>`
      )
    );
    expect(snapshot?.truncated).toBe(true);
    expect(
      JSON.stringify(snapshot).match(/"tag"/gu)?.length
    ).toBeLessThanOrEqual(5000);
  });

  it("marks the snapshot truncated when it exceeds the text limit", () => {
    const paragraph = `<p>${"word ".repeat(1000)}</p>`;
    const snapshot = captureBody(
      articlePage(`<article>${paragraph.repeat(60)}</article>`)
    );
    expect(snapshot?.truncated).toBe(true);
    const total = JSON.stringify(snapshot?.nodes ?? []).match(
      /word /gu
    )?.length;
    expect(total).toBeLessThanOrEqual(40_000);
  });

  it("drops a whole emoji when it straddles the text limit", () => {
    const prefix = "x".repeat(199_999);
    const snapshot = captureBody(
      articlePage(`<article><p>${prefix}😀tail</p></article>`)
    );

    expect(snapshot?.truncated).toBe(true);
    expect(snapshot?.nodes).toMatchObject([{ children: [prefix] }]);
  });

  it("marks the snapshot truncated when elements nest deeper than 40 levels", () => {
    const deep = `${"<div>".repeat(60)}DEEP TEXT${"</div>".repeat(60)}`;
    const snapshot = captureBody(
      articlePage(`<article><p>${LONG}</p>${deep}</article>`)
    );
    expect(snapshot?.truncated).toBe(true);
    expect(JSON.stringify(snapshot)).not.toContain("DEEP TEXT");
  });

  it("converts a truncated page into blocks flagged as truncated", () => {
    const snapshot = captureBody(
      articlePage(
        `<article><p>${LONG}</p>${"<span>x</span>".repeat(5200)}</article>`
      )
    );
    const result = readNotionArticleBlocks(snapshot);
    expect(result).toMatchObject({ value: { truncated: true } });
  });
});

describe("injection", () => {
  it("is self-contained when serialized and evaluated in a fresh context", () => {
    const page = new JSDOM(representativeArticleHtml, { url: BODY_PAGE_URL });
    const getComputedStyle = page.window.getComputedStyle.bind(page.window);
    const globals = {
      document: page.window.document,
      getComputedStyle,
      location: page.window.location,
      URL,
    };
    vi.stubGlobal("document", page.window.document);
    vi.stubGlobal("location", page.window.location);
    vi.stubGlobal("getComputedStyle", getComputedStyle);
    const expected = captureNotionArticleBody(BODY_PAGE_URL);
    const injected: unknown = runInNewContext(
      `(${captureNotionArticleBody.toString()})`,
      globals
    );
    expect(typeof injected).toBe("function");
    if (typeof injected !== "function") {
      return;
    }
    const actual: unknown = injected(BODY_PAGE_URL);
    expect(JSON.parse(JSON.stringify(actual))).toEqual(
      JSON.parse(JSON.stringify(expected))
    );
    expect(expected?.nodes.length).toBeGreaterThan(0);
  });
});
