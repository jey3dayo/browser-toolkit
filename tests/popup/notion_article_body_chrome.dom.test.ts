import { runInNewContext } from "node:vm";
import { JSDOM } from "jsdom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readNotionArticleBlocks } from "@/popup/notion_article_blocks";
import { captureNotionArticleBody } from "@/popup/notion_article_body";
import { articlePage, FILLER } from "../fixtures/notionArticleBody";
import { BODY_PAGE_URL, captureBody } from "../helpers/captureArticleBody";
import { expectValidBlocks, successValue } from "../helpers/notionBlocks";

afterEach(() => vi.unstubAllGlobals());

const BODY_IMAGE = "https://images.example.com/body.png";
const AVATAR = "https://images.example.com/avatar.png";
const FIGURE_IMAGE = "https://images.example.com/figure.png";
const SHORT = FILLER;
const LONG = FILLER.repeat(2);

function blocksOf(html: string) {
  const content = successValue(readNotionArticleBlocks(captureBody(html)));
  expectValidBlocks(content.blocks);
  return { json: JSON.stringify(content.blocks), types: content.blocks };
}

function withHeader(header: string, body = `<p>BODY ${LONG}</p>`) {
  return articlePage(`<article>${header}${body}</article>`);
}

const articleWithMetaHeader = articlePage(`
<article>
  <header>
    <img src="${AVATAR}" width="25" height="25" alt="">
    <h1>ARTICLE TITLE</h1>
    <a rel="author" href="/author">AUTHOR NAME</a>
    <time datetime="2026-12-01">2026/12/02</time>
  </header>
  <div>
    <h2>Intro heading</h2>
    <p>First paragraph. ${LONG}</p>
    <p><img src="${BODY_IMAGE}" width="600" height="300" alt="Diagram"></p>
    <h2>Second heading</h2>
    <p>Second paragraph with a footnote<sup><a href="#fn-1">[1]</a></sup>. ${LONG}</p>
    <pre><code class="language-sh">echo body-code</code></pre>
    <section>
      <span>FOOTNOTES TITLE</span>
      <ol><li id="fn-1"><p>FOOTNOTE TEXT is part of the article body. ${SHORT}</p></li></ol>
    </section>
  </div>
</article>`);

describe("dropping an article header that only carries metadata", () => {
  it("drops a header of title, author and date and keeps the body", () => {
    const { json } = blocksOf(articleWithMetaHeader);
    for (const word of ["ARTICLE TITLE", "AUTHOR NAME", "2026/12/02", AVATAR]) {
      expect(json).not.toContain(word);
    }
    for (const word of [
      "Intro heading",
      "First paragraph.",
      "Second heading",
      "Second paragraph with a footnote",
      "echo body-code",
      "FOOTNOTE TEXT is part of the article body.",
      BODY_IMAGE,
    ]) {
      expect(json).toContain(word);
    }
  });

  it("keeps a header whose date is missing", () => {
    const { json } = blocksOf(
      withHeader("<header><h1>NODATE</h1><address>WRITER</address></header>")
    );
    expect(json).toContain("NODATE");
  });

  it("keeps a header that belongs to a section of the body", () => {
    const { json } = blocksOf(
      articlePage(
        `<article><section><header><h1>SECTIONHEAD</h1><time>2026/12/02</time></header><p>BODY ${LONG}</p></section></article>`
      )
    );
    expect(json).toContain("SECTIONHEAD");
  });

  it("keeps a header with a large image", () => {
    const { json } = blocksOf(
      withHeader(
        `<header><h1>HEADING</h1><time>2026/12/02</time><img src="${FIGURE_IMAGE}" width="600" height="300" alt=""></header>`
      )
    );
    expect(json).toContain(FIGURE_IMAGE);
  });

  it("keeps a short lead next to the heading and the date", () => {
    const { json } = blocksOf(
      withHeader(
        "<header><h1>HEADING</h1><time>2026/12/02</time><div>返金には領収書の原本が必要です。</div></header>"
      )
    );
    expect(json).toContain("返金には領収書の原本が必要です。");
  });

  it("keeps a subtitle in a second heading", () => {
    const { json } = blocksOf(
      withHeader(
        `<header><h1>HEADING</h1><h2>DEK ${"d".repeat(210)}</h2><time>2026/12/02</time></header>`,
        ""
      )
    );
    expect(json).toContain("DEK");
  });

  it("keeps a lead that is wrapped in a link", () => {
    const { json } = blocksOf(
      withHeader(
        `<header><h1>HEADING</h1><time>2026/12/02</time><a href="/x">LINKLEAD ${"l".repeat(200)}</a></header>`
      )
    );
    expect(json).toContain("LINKLEAD");
  });

  it("keeps a header that has a lead paragraph", () => {
    const { json } = blocksOf(
      withHeader(
        `<header><h1>HEADING</h1><time>2026/12/02</time><p>LEAD ${LONG}</p></header>`
      )
    );
    expect(json).toContain("LEAD");
  });

  it("does not switch to a second article when the first loses its header", () => {
    const heading = "H".repeat(85);
    const { json } = blocksOf(
      articlePage(
        `<main><article><header><h1>${heading}</h1><time>2026/12/02</time></header><p>PRIMARY ${"p".repeat(170)}</p></article><article><p>RELATED ${"r".repeat(210)}</p></article></main>`
      )
    );
    expect(json).toContain("PRIMARY");
    expect(json).not.toContain("RELATED");
  });
});

describe("leaving anything named comments in place", () => {
  it("keeps a last section titled Comments", () => {
    const { json } = blocksOf(
      articlePage(
        `<div role="main"><section id="intro"><h1>Style</h1><p>INTRO ${LONG}</p></section><section id="comments"><h2>Comments</h2><p>LASTSECTION ${LONG}</p></section></div>`
      )
    );
    expect(json).toContain("LASTSECTION");
  });

  it("keeps a section named after SQL comments", () => {
    const { json } = blocksOf(
      articlePage(
        `<article><p>INTRO ${LONG}</p><section id="sql_comments"><h2>SQL comments</h2><p>EXPLAINED ${LONG}</p></section></article>`
      )
    );
    expect(json).toContain("EXPLAINED");
  });

  it("keeps a comments block followed by an image", () => {
    const { json } = blocksOf(
      articlePage(
        `<article><p>BODY ${LONG}</p><div class="comments"><p>NOTES ${LONG}</p></div><img src="${FIGURE_IMAGE}" width="600" height="300" alt=""></article>`
      )
    );
    expect(json).toContain("NOTES");
    expect(json).toContain(FIGURE_IMAGE);
  });

  it("keeps comment lines inside highlighted code", () => {
    const { json } = blocksOf(
      articlePage(
        `<article><p>BODY ${LONG}</p><pre><code><span class="token comment"># INSTALL-STEP</span>\nnpm i</code></pre></article>`
      )
    );
    expect(json).toContain("INSTALL-STEP");
  });

  it("reads a page with thousands of empty comment blocks without slowing down", () => {
    const empty = '<div class="comments"></div>'.repeat(2000);
    const started = performance.now();
    const { json } = blocksOf(
      articlePage(`<article><p>BODY ${LONG}</p>${empty}</article>`)
    );
    expect(json).toContain("BODY");
    expect(performance.now() - started).toBeLessThan(3000);
  });
});

describe("page chrome rules never change which block is the article", () => {
  it("keeps the post when its own class names comments and a sibling is long", () => {
    const { json } = blocksOf(
      articlePage(
        `<main><div class="post comments-open"><p>BODY ${FILLER.repeat(5)}</p></div><div><p>OTHER ${LONG}</p></div></main>`
      )
    );
    expect(json).toContain("BODY");
  });
});

describe("injection with a header to drop", () => {
  it("gives the same result when serialized and evaluated in a fresh context", () => {
    const page = new JSDOM(articleWithMetaHeader, { url: BODY_PAGE_URL });
    const getComputedStyle = page.window.getComputedStyle.bind(page.window);
    vi.stubGlobal("document", page.window.document);
    vi.stubGlobal("location", page.window.location);
    vi.stubGlobal("getComputedStyle", getComputedStyle);
    const expected = captureNotionArticleBody(BODY_PAGE_URL);
    const injected: unknown = runInNewContext(
      `(${captureNotionArticleBody.toString()})`,
      {
        document: page.window.document,
        getComputedStyle,
        location: page.window.location,
        URL,
      }
    );
    expect(typeof injected).toBe("function");
    if (typeof injected !== "function") {
      return;
    }
    const actual: unknown = injected(BODY_PAGE_URL);
    expect(JSON.parse(JSON.stringify(actual))).toEqual(
      JSON.parse(JSON.stringify(expected))
    );
    expect(JSON.stringify(expected)).not.toContain("ARTICLE TITLE");
  });
});

describe("never narrowing the article to part of its body", () => {
  it("keeps a short body next to a much longer block of reader comments", () => {
    const { json } = blocksOf(
      articlePage(
        `<article><p>BODY ${LONG}</p><div><p>COMMENTS ${FILLER.repeat(10)}</p></div></article>`
      )
    );
    expect(json).toContain("BODY");
    expect(json).toContain("COMMENTS");
  });

  it("keeps the body when a sibling holds a long ruby annotation", () => {
    const { json } = blocksOf(
      articlePage(
        `<article><p>BODY ${LONG}</p><div><p>RUBY text <ruby>kanji<rt>${"a".repeat(1500)}</rt></ruby> and more words follow here.</p></div></article>`
      )
    );
    expect(json).toContain("BODY");
  });

  it("keeps a figure that follows the wrapper of the paragraphs", () => {
    const { json } = blocksOf(
      articlePage(
        `<article><div><p>BODY ${LONG}</p></div><figure><img src="${FIGURE_IMAGE}" width="600" height="300" alt=""></figure></article>`
      )
    );
    expect(json).toContain(FIGURE_IMAGE);
  });

  it("keeps body text that comes after a scan that ran out of budget", () => {
    const comments = "<!---->".repeat(100_000);
    const { json } = blocksOf(
      articlePage(
        `<article><div><p>FIRST ${LONG}</p></div>${comments}<div><p>LATER ${LONG}</p></div></article>`
      )
    );
    expect(json).toContain("FIRST");
    expect(json).toContain("LATER");
  });

  it("converts a lone blockquote into a quote block", () => {
    const { types } = blocksOf(
      articlePage(
        `<article><blockquote><p>QUOTE ${LONG}</p></blockquote></article>`
      )
    );
    expect(types.map(({ type }) => type)).toEqual(["quote"]);
  });

  it("keeps a short closing section after a long section", () => {
    const { json } = blocksOf(
      articlePage(`<article>
        <section><h2>Main</h2><p>MAINTEXT ${FILLER.repeat(5)}</p></section>
        <section><h2>CONCLUSION</h2><p>SUMMARY wraps the article up briefly.</p></section>
      </article>`)
    );
    expect(json).toContain("CONCLUSION");
    expect(json).toContain("SUMMARY");
  });

  it("keeps a list that sits next to the paragraphs", () => {
    const { json } = blocksOf(
      articlePage(`<article><div>
        <div><p>A ${LONG}</p><p>B ${LONG}</p></div>
        <div><ul><li>POINT ONE is a short list item.</li></ul></div>
      </div></article>`)
    );
    expect(json).toContain("POINT ONE");
  });

  it("keeps both sides of an itemprop articleBody split 86 to 14", () => {
    const { json } = blocksOf(
      articlePage(`<article><div itemprop="articleBody">
        <section><p>FIRST ${FILLER.repeat(6)}</p></section>
        <section><p>SECOND ${FILLER}</p></section>
      </div></article>`)
    );
    expect(json).toContain("FIRST");
    expect(json).toContain("SECOND");
  });
});
