import { JSDOM } from "jsdom";
import { afterEach, expect, it, vi } from "vitest";
import {
  captureNotionArticle,
  readNotionArticleMetadata,
} from "@/popup/notion_article";

const ARTICLE_URL = "https://news.example.com/section/article";

function capture(html: string, url = ARTICLE_URL) {
  const page = new JSDOM(html, { url });
  vi.stubGlobal("document", page.window.document);
  vi.stubGlobal("location", page.window.location);
  try {
    return captureNotionArticle(url);
  } finally {
    page.window.close();
  }
}

afterEach(() => vi.unstubAllGlobals());

it("prioritizes article metadata, preserves author order and local publication day, and resolves the OG image against the page", () => {
  const snapshot = capture(`
    <base href="https://elsewhere.example.com/">
    <meta name="description" content="Secondary description">
    <meta property="og:description" content="OG description">
    <meta name="author" content="Secondary author">
    <meta property="article:published_time" content="2026-12-01">
    <meta property="og:image" content="../cover.jpg">
    <script type="application/ld+json">not JSON</script>
    <script type="application/ld+json">{
      "@graph": [
        {"@type":"NewsArticle","url":"/other","author":{"name":"Wrong author"}},
        {"@type":["Thing","https://schema.org/NewsArticle"],"url":"/section/article",
         "author":[{"name":"First"},{"name":" "},{"name":"Second"}],
         "datePublished":"2026-11-30T23:13:00-08:00",
         "image":{"url":"https://img.example.com/other.jpg"}}
      ]
    }</script>
  `);
  expect(readNotionArticleMetadata(snapshot, ARTICLE_URL)).toEqual({
    author: "First、Second",
    coverUrl: "https://news.example.com/cover.jpg",
    description: "OG description",
    publicationDate: "2026-11-30",
  });
});

it("uses nonempty fallback metadata when a preferred value is missing or invalid", () => {
  const snapshot = capture(`
    <meta property="og:description" content=" ">
    <meta name="description" content="Description">
    <meta name="author" content="Meta author">
    <meta property="article:published_time" content="2026-12-01T00:00:00+09:00">
    <meta property="og:image" content="https://192.0.2.1/cover.jpg">
    <script type="application/ld+json">{
      "@type":"BlogPosting",
      "url":"/section/article",
      "author":{"@type":"Person"},
      "datePublished":"2026-02-30T13:00:00Z",
      "image":["http://img.example.com/insecure.jpg",{"contentUrl":"./image.jpg"}]
    }</script>
  `);
  expect(readNotionArticleMetadata(snapshot, ARTICLE_URL)).toEqual({
    author: "Meta author",
    coverUrl: "https://news.example.com/section/image.jpg",
    description: "Description",
    publicationDate: "2026-12-01",
  });
});

it("follows the target page’s mainEntity reference past related articles and pages", () => {
  const snapshot = capture(`
    <script type="application/ld+json">{"@graph":[
      {"@type":"Article","@id":"/related#article","author":{"name":"Wrong author"},"datePublished":"2026-11-29","image":"/wrong.jpg"},
      {"@type":"WebPage","url":"/related","mainEntity":{"@id":"/related#article"}},
      {"@type":"WebPage","@id":"#webpage","mainEntity":{"@id":"#article"}},
      {"@type":"NewsArticle","@id":"#article","author":{"name":"Right author"},"datePublished":"2026-12-01","image":"/right.jpg"}
    ]}</script>
  `);
  expect(readNotionArticleMetadata(snapshot, ARTICLE_URL)).toMatchObject({
    author: "Right author",
    coverUrl: "https://news.example.com/right.jpg",
    publicationDate: "2026-12-01",
  });
});

it.each([
  { competingUrl: "#related", tabFragment: "" },
  { competingUrl: "#related", tabFragment: "#heading" },
  { competingUrl: ARTICLE_URL, tabFragment: "" },
])(
  "uses mainEntity before Article.url ($competingUrl, tab fragment $tabFragment)",
  ({ competingUrl, tabFragment }) => {
    const url = `${ARTICLE_URL}${tabFragment}`;
    const snapshot = capture(
      `
      <script type="application/ld+json">{"@graph":[
        {"@type":"Article","url":"${competingUrl}","author":{"name":"Related author"},
         "datePublished":"2026-11-29","image":"/related.jpg"},
        {"@type":"WebPage","@id":"#webpage","mainEntity":{"@id":"#article"}},
        {"@type":"NewsArticle","@id":"#article","author":{"name":"Article author"},
         "datePublished":"2026-12-01","image":"/article.jpg"}
      ]}</script>
      `,
      url
    );
    expect(readNotionArticleMetadata(snapshot, url)).toMatchObject({
      author: "Article author",
      coverUrl: "https://news.example.com/article.jpg",
      publicationDate: "2026-12-01",
    });
  }
);

it.each(["", "#heading"])(
  "ignores mainEntity from a WebPage at a different fragment (tab fragment %s)",
  (tabFragment) => {
    const url = `${ARTICLE_URL}${tabFragment}`;
    const snapshot = capture(
      `
      <script type="application/ld+json">{"@graph":[
        {"@type":"WebPage","url":"#related","mainEntity":{"@id":"#related-article"}},
        {"@type":"Article","@id":"#related-article","author":{"name":"Related author"},
         "datePublished":"2026-11-29","image":"/related.jpg"},
        {"@type":"NewsArticle","url":"/section/article","author":{"name":"Article author"},
         "datePublished":"2026-12-01","image":"/article.jpg"}
      ]}</script>
      `,
      url
    );
    expect(readNotionArticleMetadata(snapshot, url)).toMatchObject({
      author: "Article author",
      coverUrl: "https://news.example.com/article.jpg",
      publicationDate: "2026-12-01",
    });
  }
);

it("falls back to a matching article URL when a typed mainEntity reference is unresolved", () => {
  const snapshot = capture(`
    <script type="application/ld+json">{"@graph":[
      {"@type":"WebPage","@id":"#webpage","mainEntity":{"@type":"Article","@id":"#missing"}},
      {"@type":"NewsArticle","url":"/section/article","author":{"name":"Article author"},
       "datePublished":"2026-12-01","image":"/article.jpg"}
    ]}</script>
  `);
  expect(readNotionArticleMetadata(snapshot, ARTICLE_URL)).toMatchObject({
    author: "Article author",
    coverUrl: "https://news.example.com/article.jpg",
    publicationDate: "2026-12-01",
  });
});

it.each(["/section/article", "#heading"])(
  "matches a tab with a heading fragment to an article at %s",
  (articleUrl) => {
    const url = `${ARTICLE_URL}#heading`;
    const snapshot = capture(
      `
      <script type="application/ld+json">{
        "@type":"Article","url":"${articleUrl}","author":{"name":"Article author"},
        "datePublished":"2026-12-01","image":"/article.jpg"
      }</script>
      `,
      url
    );
    expect(readNotionArticleMetadata(snapshot, url)).toMatchObject({
      author: "Article author",
      coverUrl: "https://news.example.com/article.jpg",
      publicationDate: "2026-12-01",
    });
  }
);

it.each(["", "#heading"])(
  "falls back to meta tags when the article URL points to a different fragment (tab fragment %s)",
  (tabFragment) => {
    const url = `${ARTICLE_URL}${tabFragment}`;
    const snapshot = capture(
      `
      <meta name="author" content="Page author">
      <meta property="article:published_time" content="2026-12-01">
      <script type="application/ld+json">{
        "@type":"Article","url":"#related","author":{"name":"Related author"},
        "datePublished":"2026-11-29","image":"/related.jpg"
      }</script>
      `,
      url
    );
    expect(readNotionArticleMetadata(snapshot, url)).toMatchObject({
      author: "Page author",
      coverUrl: undefined,
      publicationDate: "2026-12-01",
    });
  }
);

it.each([
  { format: "string", reference: "#related" },
  { format: "url object", reference: { url: "#related" } },
  { format: "ID object", reference: { "@id": "#related" } },
])(
  "ignores mainEntityOfPage at a different fragment ($format)",
  ({ reference }) => {
    const snapshot = capture(`
      <meta name="author" content="Page author">
      <meta property="article:published_time" content="2026-12-01">
      <script type="application/ld+json">{
        "@type":"Article","mainEntityOfPage":${JSON.stringify(reference)},"author":{"name":"Related author"},
        "datePublished":"2026-11-29","image":"/related.jpg"
      }</script>
    `);
    expect(readNotionArticleMetadata(snapshot, ARTICLE_URL)).toMatchObject({
      author: "Page author",
      coverUrl: undefined,
      publicationDate: "2026-12-01",
    });
  }
);

it.each([
  { name: "fragmentless URL", reference: "/section/article", webPages: [] },
  { name: "matching fragment", reference: { url: "#heading" }, webPages: [] },
  {
    name: "resolved WebPage ID",
    reference: { "@id": "#webpage" },
    webPages: [{ "@id": "#webpage", "@type": "WebPage", url: "#heading" }],
  },
])(
  "finds mainEntityOfPage at the target ($name)",
  ({ reference, webPages }) => {
    const url = `${ARTICLE_URL}#heading`;
    const snapshot = capture(
      `<script type="application/ld+json">${JSON.stringify([
        ...webPages,
        {
          "@type": "Article",
          author: { name: "Article author" },
          datePublished: "2026-12-01",
          image: "/article.jpg",
          mainEntityOfPage: reference,
        },
      ])}</script>`,
      url
    );
    expect(readNotionArticleMetadata(snapshot, url)).toMatchObject({
      author: "Article author",
      coverUrl: "https://news.example.com/article.jpg",
      publicationDate: "2026-12-01",
    });
  }
);

it("does not accept a matching WebPage ID when its URL points to another fragment", () => {
  const snapshot = capture(`
    <meta name="author" content="Page author">
    <meta property="article:published_time" content="2026-12-01">
    <script type="application/ld+json">[
      {"@type":"WebPage","@id":"/section/article","url":"#related"},
      {"@type":"Article","mainEntityOfPage":{"@id":"/section/article"},"author":{"name":"Related author"},
       "datePublished":"2026-11-29","image":"/related.jpg"}
    ]</script>
  `);
  expect(readNotionArticleMetadata(snapshot, ARTICLE_URL)).toMatchObject({
    author: "Page author",
    coverUrl: undefined,
    publicationDate: "2026-12-01",
  });
});

it.each([
  { format: "string ID", reference: "#related-article" },
  { format: "object ID", reference: { "@id": "#related-article" } },
  { format: "object URL", reference: { url: "#related" } },
])(
  "checks a resolved mainEntity article URL against the target ($format)",
  ({ reference }) => {
    const url = `${ARTICLE_URL}#heading`;
    const snapshot = capture(
      `
      <script type="application/ld+json">{"@graph":[
        {"@type":"WebPage","@id":"#webpage","mainEntity":${JSON.stringify(reference)}},
        {"@type":"Article","@id":"#related-article","url":"#related","author":{"name":"Related author"},
         "datePublished":"2026-11-29","image":"/related.jpg"},
        {"@type":"NewsArticle","url":"/section/article","author":{"name":"Article author"},
         "datePublished":"2026-12-01","image":"/article.jpg"}
      ]}</script>
      `,
      url
    );
    expect(readNotionArticleMetadata(snapshot, url)).toMatchObject({
      author: "Article author",
      coverUrl: "https://news.example.com/article.jpg",
      publicationDate: "2026-12-01",
    });
  }
);

it("uses the full tab URL when Article and WebPage are identified by ID", () => {
  const url = `${ARTICLE_URL}#heading`;
  const snapshot = capture(
    `
    <script type="application/ld+json">{"@graph":[
      {"@type":"WebPage","@id":"#related","mainEntity":{"@id":"#related-article"}},
      {"@type":"Article","@id":"#related-article","author":{"name":"Related author"},
       "datePublished":"2026-11-29","image":"/related.jpg"},
      {"@type":"Article","@id":"#heading","author":{"name":"Article author"},
       "datePublished":"2026-12-01","image":"/article.jpg"}
    ]}</script>
    `,
    url
  );
  expect(readNotionArticleMetadata(snapshot, url)).toMatchObject({
    author: "Article author",
    coverUrl: "https://news.example.com/article.jpg",
    publicationDate: "2026-12-01",
  });
});

it("resolves a typed mainEntity reference by its full ID across JSON-LD scripts", () => {
  const snapshot = capture(`
    <script type="application/ld+json">{"@graph":[
      {"@id":"#related","@type":"Article","author":{"name":"Other fragment"}}
    ]}</script>
    <script type="application/ld+json">{"@graph":[
      {"@id":"#webpage","@type":"WebPage","mainEntity":{"@type":"NewsArticle","@id":"#article"}}
    ]}</script>
    <script type="application/ld+json">{"@graph":[
      {"@id":"${ARTICLE_URL}#article","author":{"name":"Article author"},"datePublished":"2026-12-01","image":"/article.jpg"}
    ]}</script>
  `);
  expect(readNotionArticleMetadata(snapshot, ARTICLE_URL)).toMatchObject({
    author: "Article author",
    coverUrl: "https://news.example.com/article.jpg",
    publicationDate: "2026-12-01",
  });
});

it("treats repeated article nodes with the same ID and content as one match", () => {
  const snapshot = capture(`
    <script type="application/ld+json">{"@graph":[
      {"@id":"#webpage","@type":"WebPage","mainEntity":{"@id":"#article"}},
      {"@type":"NewsArticle","@id":"#article","author":{"@type":"Person","name":"Article author"},
       "datePublished":"2026-12-01","image":"/article.jpg"}
    ]}</script>
    <script type="application/ld+json">{
      "image":"/article.jpg","datePublished":"2026-12-01","author":{"name":"Article author","@type":"Person"},
      "@id":"${ARTICLE_URL}#article","@type":"NewsArticle"
    }</script>
  `);
  expect(readNotionArticleMetadata(snapshot, ARTICLE_URL)).toMatchObject({
    author: "Article author",
    coverUrl: "https://news.example.com/article.jpg",
    publicationDate: "2026-12-01",
  });
});

it("uses meta tags when none of the declared articles can be associated with the target URL", () => {
  const snapshot = capture(`
    <meta name="author" content="Page author">
    <meta property="article:published_time" content="2026-12-01">
    <script type="application/ld+json">[
      {"@type":"Article","url":"/related","author":{"name":"Related author"},"datePublished":"2026-11-29","image":"/wrong.jpg"},
      {"@type":"BlogPosting","author":{"name":"Unidentified author"},"image":"/unidentified.jpg"}
    ]</script>
  `);
  expect(readNotionArticleMetadata(snapshot, ARTICLE_URL)).toMatchObject({
    author: "Page author",
    coverUrl: undefined,
    publicationDate: "2026-12-01",
  });
});

it("does not access the document if the committed URL differs from the selected URL", () => {
  vi.stubGlobal("location", new URL(ARTICLE_URL));
  vi.stubGlobal("document", undefined);
  expect(captureNotionArticle("https://news.example.com/old")).toBeNull();
});
