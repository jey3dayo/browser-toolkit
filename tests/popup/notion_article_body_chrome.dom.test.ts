import { afterEach, describe, expect, it, vi } from "vitest";
import { readNotionArticleBlocks } from "@/popup/notion_article_blocks";
import { articlePage, FILLER } from "../fixtures/notionArticleBody";
import { captureBody } from "../helpers/captureArticleBody";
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
        <p>FIRST ${COMMENT}</p>
        <p>SECOND ${COMMENT}</p>
        <p>THIRD ${COMMENT}</p>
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
      "FIRST Reader comment",
      "SECOND Reader comment",
      "THIRD Reader comment",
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
