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
const PLACEHOLDER_IMAGE = "https://images.example.com/placeholder.png";
const FIGURE_IMAGE = "https://images.example.com/figure.png";
const SHORT = FILLER;
const LONG = FILLER.repeat(2);
const COMMENT = `${FILLER}Reader comment text that goes on for about one hundred and fifty characters so that it counts as a real paragraph. `;
const BLURB =
  "Publication blurb that describes the team behind this blog in roughly ninety characters.";

function blocksOf(html: string) {
  const content = successValue(readNotionArticleBlocks(captureBody(html)));
  expectValidBlocks(content.blocks);
  return { json: JSON.stringify(content.blocks), types: content.blocks };
}

const articleWithPageChrome = articlePage(`
<article>
  <div>
    <img src="${AVATAR}" width="45" height="45" alt="">
    <span>PUBLICATION BAR NAME</span>
  </div>
  <header>
    <h1>ARTICLE TITLE</h1>
    <a href="/author">AUTHOR NAME</a>
    <time datetime="2026-12-01">2026/12/02</time>
  </header>
  <div>
    <section>
      <div>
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
        <div>
          <img src="${AVATAR}" width="80" height="80" alt="">
          <a href="/publication">PUBLICATION NAME</a>
          <p>${BLURB}</p>
        </div>
      </div>
      <div id="discuss" class="BLZnjq_commentsContainer">
        <h3>DISCUSSION HEADING</h3>
        <p>COMMENTONE ${COMMENT}</p>
        <p>COMMENTTWO ${COMMENT}</p>
        <p>COMMENTTHREE ${COMMENT}</p>
        <img src="${PLACEHOLDER_IMAGE}" width="300" height="200" alt="">
      </div>
    </section>
  </div>
</article>`);

describe("trimming page chrome around the article body", () => {
  it("drops the article header and the comment section", () => {
    const { json } = blocksOf(articleWithPageChrome);
    for (const word of [
      "ARTICLE TITLE",
      "AUTHOR NAME",
      "2026/12/02",
      "DISCUSSION HEADING",
      "COMMENTONE",
      "COMMENTTWO",
      "COMMENTTHREE",
      PLACEHOLDER_IMAGE,
    ]) {
      expect(json).not.toContain(word);
    }
  });

  it("keeps headings, paragraphs, images, code and footnotes of the body", () => {
    const { json } = blocksOf(articleWithPageChrome);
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

  it("keeps a header that carries a lead paragraph", () => {
    const { json } = blocksOf(
      articlePage(
        `<article><header><h1>TITLE</h1><p>LEAD ${LONG}</p></header><p>BODY ${LONG}</p></article>`
      )
    );
    expect(json).toContain("LEAD");
    expect(json).toContain("BODY");
  });

  it("keeps the heading in a header that belongs to a section of the body", () => {
    const { json } = blocksOf(
      articlePage(
        `<article><section><header><h2>SECTION HEADING</h2></header><p>BODY ${LONG}</p></section></article>`
      )
    );
    expect(json).toContain("SECTION HEADING");
  });

  it("keeps an article that only has comments in a class name of its own wrapper", () => {
    const { json } = blocksOf(
      articlePage(
        `<article class="post comments-open"><p>BODY ${LONG}</p></article>`
      )
    );
    expect(json).toContain("BODY");
  });

  it("keeps the body when a wrapper that contains it is named after comments", () => {
    const { json } = blocksOf(
      articlePage(
        `<div class="comments-enabled"><div><p>BODY ${LONG}</p></div></div>`
      )
    );
    expect(json).toContain("BODY");
  });
});

describe("keeping what only looks like page chrome", () => {
  it("keeps paragraphs on both sides of a block whose class says comment", () => {
    const { json } = blocksOf(
      articlePage(
        `<article><div class="comment-body"><p>FIRSTHALF ${LONG}</p></div><p>SECONDHALF ${LONG}</p></article>`
      )
    );
    expect(json).toContain("FIRSTHALF");
    expect(json).toContain("SECONDHALF");
  });

  it("keeps a section about HTML comments with its paragraph and figure", () => {
    const { json } = blocksOf(
      articlePage(
        `<article><p>INTRO ${LONG}</p><section id="html-comments"><h2>HTML comments</h2><p>EXPLAINED ${LONG}</p><figure><img src="${FIGURE_IMAGE}" width="600" height="300" alt=""></figure></section></article>`
      )
    );
    expect(json).toContain("EXPLAINED");
    expect(json).toContain(FIGURE_IMAGE);
  });

  it("keeps comment lines inside a code block", () => {
    const { json } = blocksOf(
      articlePage(
        `<article><p>INTRO ${LONG}</p><pre><code><span class="token comment">// COMMENTLINE</span>\nrun();</code></pre></article>`
      )
    );
    expect(json).toContain("COMMENTLINE");
  });

  it("keeps a comments block that is followed by more of the article", () => {
    const { json } = blocksOf(
      articlePage(
        `<article><p>BEFORE ${LONG}</p><div class="comments"><p>MIDDLE ${LONG}</p></div><p>AFTER ${LONG}</p></article>`
      )
    );
    expect(json).toContain("MIDDLE");
    expect(json).toContain("AFTER");
  });

  it("drops a trailing comments block", () => {
    const { json } = blocksOf(
      articlePage(
        `<article><p>BODY ${LONG}</p><div id="comments"><p>TRAILING ${LONG}</p></div></article>`
      )
    );
    expect(json).toContain("BODY");
    expect(json).not.toContain("TRAILING");
  });

  it("keeps a header that carries a lead and an image next to its heading", () => {
    const { json } = blocksOf(
      articlePage(
        `<article><header><h1>HEADING</h1><div>LEAD ${LONG}</div><img src="${FIGURE_IMAGE}" width="600" height="300" alt=""></header><p>BODY ${LONG}</p></article>`
      )
    );
    expect(json).toContain("LEAD");
    expect(json).toContain(FIGURE_IMAGE);
  });

  it("keeps a header that has a date and a lead", () => {
    const { json } = blocksOf(
      articlePage(
        `<article><header><h1>HEADING</h1><time>2026/12/02</time><div>LEAD ${LONG}</div></header><p>BODY ${LONG}</p></article>`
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

  it("keeps the post when a wrapper is named comment and a related block follows", () => {
    const { json } = blocksOf(
      articlePage(
        `<div class="entry tone-comment"><p>BODY ${FILLER.repeat(5)}</p></div><div class="related"><p>RELATED ${LONG}</p></div>`
      )
    );
    expect(json).toContain("BODY");
    expect(json).not.toContain("RELATED");
  });

  it("keeps a short article whose comments block would leave it under the minimum", () => {
    const { json } = blocksOf(
      articlePage(
        `<article><p>BODY ${"b".repeat(100)}</p><div id="comments"><p>COMMENTS ${LONG}</p></div></article><div class="related"><p>RELATED ${LONG}</p></div>`
      )
    );
    expect(json).toContain("BODY");
    expect(json).not.toContain("RELATED");
  });

  it("does not match words that only contain comment", () => {
    const { json } = blocksOf(
      articlePage(
        `<article><p>BODY ${LONG}</p><div class="commentary"><p>COMMENTARY ${LONG}</p></div></article>`
      )
    );
    expect(json).toContain("COMMENTARY");
  });

  it("keeps comment tokens inside code highlighted by common libraries", () => {
    const { json } = blocksOf(
      articlePage(
        `<article><p>BODY ${LONG}</p><pre><code><span class="token comment"># INSTALL-STEP</span>\nnpm i</code></pre><pre><code><span class="hljs-comment">// HLJS-NOTE</span>\nrun()</code></pre></article>`
      )
    );
    expect(json).toContain("INSTALL-STEP");
    expect(json).toContain("HLJS-NOTE");
  });

  it("keeps a paragraph whose class is comment", () => {
    const { json } = blocksOf(
      articlePage(
        `<article><p>BODY ${LONG}</p><p class="comment">NOTE ${LONG}</p></article>`
      )
    );
    expect(json).toContain("NOTE");
  });

  it("keeps a lead in a header when the lead is not a paragraph", () => {
    const { json } = blocksOf(
      articlePage(
        `<article><header><h1>TITLE</h1><div class="lead">LEADDIV ${LONG}</div></header><p>BODY ${LONG}</p></article>`
      )
    );
    expect(json).toContain("LEADDIV");
  });
});

describe("injection with page chrome", () => {
  it("gives the same result when serialized and evaluated in a fresh context", () => {
    const page = new JSDOM(articleWithPageChrome, { url: BODY_PAGE_URL });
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
    expect(JSON.stringify(expected)).not.toContain("COMMENTONE");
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
