import { JSDOM } from "jsdom";
import { vi } from "vitest";
import { captureNotionArticleBody } from "@/popup/notion_article_body";

export const BODY_PAGE_URL = "https://blog.example.com/posts/1";

export function captureBody(html: string, url = BODY_PAGE_URL) {
  const page = new JSDOM(html, { url });
  vi.stubGlobal("document", page.window.document);
  vi.stubGlobal("location", page.window.location);
  vi.stubGlobal(
    "getComputedStyle",
    page.window.getComputedStyle.bind(page.window)
  );
  try {
    return captureNotionArticleBody(url);
  } finally {
    page.window.close();
  }
}
