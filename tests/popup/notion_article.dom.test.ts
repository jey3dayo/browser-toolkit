import { JSDOM } from "jsdom";
import { afterEach, expect, it, vi } from "vitest";
import {
  canLoadNotionCover,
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

it("only accepts a successful, direct image response", async () => {
  const url = "https://images.example.com/available.png";
  const response = (status: number, contentType: string, redirected = false) =>
    Object.defineProperties(
      new Response(new Uint8Array([1]), {
        headers: { "Content-Type": contentType },
        status,
      }),
      { redirected: { value: redirected }, url: { value: url } }
    );
  vi.stubGlobal(
    "fetch",
    vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(response(401, "image/png"))
      .mockResolvedValueOnce(response(200, "text/html"))
      .mockResolvedValueOnce(response(200, "image/png", true))
      .mockResolvedValueOnce(response(200, "image/png"))
  );

  await expect(canLoadNotionCover(url)).resolves.toBe(false);
  await expect(canLoadNotionCover(url)).resolves.toBe(false);
  await expect(canLoadNotionCover(url)).resolves.toBe(false);
  await expect(canLoadNotionCover(url)).resolves.toBe(true);
});

it.each([
  { body: null, status: 204 },
  { body: "", status: 200 },
])(
  "rejects an image response with an empty body (HTTP $status)",
  async ({ status, body }) => {
    const url = "https://images.example.com/empty.png";
    const response = new Response(body, {
      headers: { "Content-Type": "image/png" },
      status,
    });
    Object.defineProperty(response, "url", { value: url });
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(response));

    await expect(canLoadNotionCover(url)).resolves.toBe(false);
  }
);

it("does not access the document if the committed URL differs from the selected URL", () => {
  vi.stubGlobal("location", new URL(ARTICLE_URL));
  vi.stubGlobal("document", undefined);
  expect(captureNotionArticle("https://news.example.com/old")).toBeNull();
});
