import { JSDOM } from "jsdom";
import { afterEach, expect, it, vi } from "vitest";
import {
  captureNotionArticle,
  fetchNotionCover,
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
    coverCandidates: [
      "https://news.example.com/cover.jpg",
      "https://img.example.com/other.jpg",
    ],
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
    coverCandidates: ["https://news.example.com/section/image.jpg"],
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
    coverCandidates: ["https://news.example.com/right.jpg"],
    publicationDate: "2026-12-01",
  });
});

it("uses the same article metadata when a heading fragment is present in the tab URL", () => {
  const url = `${ARTICLE_URL}#heading`;
  const snapshot = capture(
    `
    <script type="application/ld+json">{
      "@type":"Article","url":"/section/article","author":{"name":"Article author"},
      "datePublished":"2026-12-01","image":"/article.jpg"
    }</script>
  `,
    url
  );
  expect(readNotionArticleMetadata(snapshot, url)).toMatchObject({
    author: "Article author",
    coverCandidates: ["https://news.example.com/article.jpg"],
    publicationDate: "2026-12-01",
  });
});

it("resolves a typed mainEntity reference by its full ID within its graph", () => {
  const snapshot = capture(`
    <script type="application/ld+json">{"@graph":[
      {"@id":"#article","@type":"Article","author":{"name":"Other graph"}}
    ]}</script>
    <script type="application/ld+json">{"@graph":[
      {"@id":"#related","@type":"Article","author":{"name":"Other fragment"}},
      {"@id":"#webpage","@type":"WebPage","mainEntity":{"@type":"NewsArticle","@id":"#article"}},
      {"@id":"#article","author":{"name":"Article author"},"datePublished":"2026-12-01","image":"/article.jpg"}
    ]}</script>
  `);
  expect(readNotionArticleMetadata(snapshot, ARTICLE_URL)).toMatchObject({
    author: "Article author",
    coverCandidates: ["https://news.example.com/article.jpg"],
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
    coverCandidates: [],
    publicationDate: "2026-12-01",
  });
});

it("only accepts an anonymous, direct image response in the selected tab", async () => {
  const url = "https://images.example.com/available.jpg";
  const imageHeaders = { "Content-Type": "image/png" };
  const fetchImage = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(new Response(null, { status: 401 }))
    .mockResolvedValueOnce(
      new Response(null, { headers: { "Content-Type": "text/html" } })
    )
    .mockResolvedValueOnce(
      Object.defineProperties(new Response(null, { headers: imageHeaders }), {
        redirected: { value: true },
        url: { value: url },
      })
    )
    .mockResolvedValueOnce(
      Object.defineProperty(
        new Response(null, { headers: imageHeaders }),
        "url",
        { value: url }
      )
    );
  vi.stubGlobal("fetch", fetchImage);
  vi.stubGlobal("location", new URL(ARTICLE_URL));

  await expect(fetchNotionCover(url, ARTICLE_URL)).resolves.toBeNull();
  await expect(fetchNotionCover(url, ARTICLE_URL)).resolves.toBeNull();
  await expect(fetchNotionCover(url, ARTICLE_URL)).resolves.toBeNull();
  await expect(fetchNotionCover(url, ARTICLE_URL)).resolves.toBe(url);
  for (const request of fetchImage.mock.calls) {
    expect(request).toEqual([
      url,
      expect.objectContaining({
        cache: "no-store",
        credentials: "omit",
        redirect: "error",
        referrerPolicy: "no-referrer",
      }),
    ]);
  }

  fetchImage.mockClear();
  await expect(
    fetchNotionCover(url, `${ARTICLE_URL}#other`)
  ).resolves.toBeNull();
  expect(fetchImage).not.toHaveBeenCalled();
});

it("does not access the document if the committed URL differs from the selected URL", () => {
  vi.stubGlobal("location", new URL(ARTICLE_URL));
  vi.stubGlobal("document", undefined);
  expect(captureNotionArticle("https://news.example.com/old")).toBeNull();
});
