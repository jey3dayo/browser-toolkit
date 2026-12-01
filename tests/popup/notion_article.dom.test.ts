import { JSDOM } from "jsdom";
import { afterEach, expect, it, vi } from "vitest";
import {
  captureNotionArticle,
  readNotionArticleMetadata,
} from "@/popup/notion_article";

const ARTICLE_URL = "https://news.example.com/section/article";

function capture(html: string) {
  const page = new JSDOM(html, { url: ARTICLE_URL });
  vi.stubGlobal("document", page.window.document);
  vi.stubGlobal("location", page.window.location);
  try {
    return captureNotionArticle(ARTICLE_URL);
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
        {"@type":"WebPage","author":{"name":"Site owner"}},
        {"@type":["Thing","https://schema.org/NewsArticle"],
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
    <meta property="og:image" content="https://127.0.0.1/cover.jpg">
    <script type="application/ld+json">{
      "@type":"BlogPosting",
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

it("does not access the document if the committed URL differs from the selected URL", () => {
  vi.stubGlobal("location", new URL(ARTICLE_URL));
  vi.stubGlobal("document", undefined);
  expect(captureNotionArticle("https://news.example.com/old")).toBeNull();
});
