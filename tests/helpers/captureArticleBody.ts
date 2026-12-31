import { JSDOM } from "jsdom";
import { vi } from "vite-plus/test";
import { captureNotionArticleBody } from "@/popup/notion_article_body";

export const BODY_PAGE_URL = "https://blog.example.com/posts/1";

type CaptureOptions = {
  alwaysVisible?: boolean;
  prepare?: (document: Document) => void;
};

export function captureBody(
  html: string,
  url = BODY_PAGE_URL,
  { alwaysVisible = false, prepare }: CaptureOptions = {}
) {
  const page = new JSDOM(html, { url });
  prepare?.(page.window.document);
  vi.stubGlobal("document", page.window.document);
  vi.stubGlobal("location", page.window.location);
  vi.stubGlobal(
    "getComputedStyle",
    alwaysVisible
      ? () => ({ display: "block", visibility: "visible" })
      : page.window.getComputedStyle.bind(page.window)
  );
  try {
    return captureNotionArticleBody(url);
  } finally {
    page.window.close();
  }
}
