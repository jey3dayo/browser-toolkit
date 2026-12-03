import { afterEach, describe, expect, it, vi } from "vitest";
import { readNotionArticleBlocks } from "@/popup/notion_article_blocks";
import { articlePage, FILLER } from "../fixtures/notionArticleBody";
import { captureBody } from "../helpers/captureArticleBody";
import { expectValidBlocks, successValue } from "../helpers/notionBlocks";

afterEach(() => vi.unstubAllGlobals());

const BODY_IMAGE = "https://images.example.com/body.png";
const PUBLICATION_AVATAR = "https://images.example.com/publication.png";
const PLACEHOLDER_IMAGE = "https://images.example.com/placeholder.png";

const articleWithPageChrome = articlePage(`
<article>
  <div>
    <img src="${PUBLICATION_AVATAR}" width="45" height="45" alt="">
    <span>PUBLICATION NAME</span>
  </div>
  <header>
    <h1>ARTICLE TITLE</h1>
    <a href="/author">AUTHOR NAME</a>
    <time datetime="2026-12-01">2026/12/02</time>
  </header>
  <div>
    <div>
      <div><button aria-label="like">LIKE BUTTON</button></div>
      <section>
        <div>
          <div>
            <a href="/topics/aws"><img src="${PUBLICATION_AVATAR}" width="26" height="26" alt=""><div>TOPIC NAME</div></a>
          </div>
          <div>
            <h2>Intro heading</h2>
            <p>First paragraph. ${FILLER}</p>
            <p><img src="${BODY_IMAGE}" width="600" height="300" alt="Diagram"></p>
            <h2>Second heading</h2>
            <p>Second paragraph with a footnote<sup><a href="#fn-1">[1]</a></sup>. ${FILLER}</p>
            <pre><code class="language-sh">echo body-code</code></pre>
            <p>Third paragraph. ${FILLER}</p>
            <section>
              <span>FOOTNOTES TITLE</span>
              <ol><li id="fn-1"><p>FOOTNOTE TEXT is part of the article body. ${FILLER}</p></li></ol>
            </section>
          </div>
          <div><button aria-label="like">LIKE BUTTON</button></div>
          <div>
            <img src="${PUBLICATION_AVATAR}" width="80" height="80" alt="">
            <a href="/publication">PUBLICATION NAME</a>
            <p>PUBLICATION INTRODUCTION</p>
          </div>
        </div>
        <div id="discuss">
          <h3>DISCUSSION HEADING</h3>
          <img src="${PLACEHOLDER_IMAGE}" width="300" height="200" alt="">
        </div>
      </section>
    </div>
  </div>
</article>`);

function blocksOf(html: string) {
  const content = successValue(readNotionArticleBlocks(captureBody(html)));
  expectValidBlocks(content.blocks);
  return JSON.stringify(content.blocks);
}

describe("trimming page chrome around the article body", () => {
  it("drops the header, topics, publication blurb and comments around the body", () => {
    const output = blocksOf(articleWithPageChrome);
    for (const word of [
      "PUBLICATION NAME",
      "ARTICLE TITLE",
      "AUTHOR NAME",
      "2026/12/02",
      "TOPIC NAME",
      "PUBLICATION INTRODUCTION",
      "DISCUSSION HEADING",
      PUBLICATION_AVATAR,
      PLACEHOLDER_IMAGE,
    ]) {
      expect(output).not.toContain(word);
    }
  });

  it("keeps headings, paragraphs, images, code and footnotes of the body", () => {
    const output = blocksOf(articleWithPageChrome);
    for (const word of [
      "Intro heading",
      "First paragraph.",
      "Second heading",
      "Second paragraph with a footnote",
      "Third paragraph.",
      "echo body-code",
      "FOOTNOTE TEXT is part of the article body.",
      BODY_IMAGE,
    ]) {
      expect(output).toContain(word);
    }
  });

  it("keeps every section of an article split into equal sections", () => {
    const output = blocksOf(
      articlePage(`<article>
        <section><h2>Part one</h2><p>ONE ${FILLER}${FILLER}</p></section>
        <section><h2>Part two</h2><p>TWO ${FILLER}${FILLER}</p></section>
      </article>`)
    );
    expect(output).toContain("ONE");
    expect(output).toContain("TWO");
  });

  it("keeps an introduction that makes up a third of the article", () => {
    const output = blocksOf(
      articlePage(`<article>
        <div><p>INTRO ${FILLER}${FILLER}</p></div>
        <div><p>REST ${FILLER}${FILLER}${FILLER}${FILLER}</p></div>
      </article>`)
    );
    expect(output).toContain("INTRO");
    expect(output).toContain("REST");
  });

  it("does not narrow an article marked with itemprop articleBody", () => {
    const output = blocksOf(
      articlePage(`<article>
        <div itemprop="articleBody">
          <section><p>FIRST ${FILLER}${FILLER}</p></section>
          <section><p>SECOND ${FILLER}${FILLER}${FILLER}${FILLER}</p></section>
        </div>
      </article>`)
    );
    expect(output).toContain("FIRST");
    expect(output).toContain("SECOND");
  });
});
