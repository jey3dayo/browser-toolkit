import { Result } from "@praha/byethrow";
import { is } from "valibot";
import { describe, expect, it, vi } from "vitest";
import {
  type NotionContentState,
  planNotionClipContent,
  readNotionClipContent,
} from "@/popup/panes/notion/notionClipPlan";
import type { NotionForm } from "@/schemas/notion";
import { type NotionBlock, NotionBlocksSchema } from "@/schemas/notion_blocks";

const FORM: NotionForm = {
  clipAction: "webpage-content",
  databaseId: "295ea6a4-eaa8-4aac-836e-70f58b27a4a4",
  dataSourceId: "7a0f31ae-5cca-42d9-9ef5-0235c21b9508",
  defaults: [],
  detectExistingPages: false,
  id: "b7c65d60-0c76-4482-b715-2a42e98070fe",
  revision: 1,
  schemaVersion: 1,
};
const NOTE = "（途中まで）";
const IMAGE_URL = "https://images.example.com/main.jpg";

function paragraph(text: string): NotionBlock {
  return {
    paragraph: { rich_text: [{ text: { content: text }, type: "text" }] },
    type: "paragraph",
  };
}

const BODY = [paragraph("一段落目"), paragraph("二段落目")];
const READY: NotionContentState = {
  blocks: BODY,
  status: "ready",
  truncated: false,
};

function plan(
  overrides: Partial<Parameters<typeof planNotionClipContent>[0]> = {}
) {
  return planNotionClipContent({
    action: "webpage-content",
    form: FORM,
    images: { "main-image": IMAGE_URL },
    state: READY,
    truncationNote: NOTE,
    ...overrides,
  });
}

describe("planNotionClipContent", () => {
  it("sends nothing for a Bookmark clip even when the body was already read", () => {
    expect(
      plan({
        action: "bookmark",
        form: {
          ...FORM,
          content: { imageSource: "main-image", pageContent: true },
        },
      })
    ).toEqual({
      blocked: false,
      blocks: [],
      imageOmitted: false,
      needsBody: false,
      truncated: false,
    });
  });

  it("places the content image before the body", () => {
    const result = plan({
      form: {
        ...FORM,
        content: { imageSource: "main-image", pageContent: true },
      },
    });
    expect(result.blocks).toEqual([
      {
        image: { external: { url: IMAGE_URL }, type: "external" },
        type: "image",
      },
      ...BODY,
    ]);
    expect(result.imageOmitted).toBe(false);
    expect(is(NotionBlocksSchema, result.blocks)).toBe(true);
  });

  it("uses the body alone when the form has no content settings", () => {
    const result = plan();
    expect(result.blocks).toEqual(BODY);
    expect(result.imageOmitted).toBe(false);
    expect(result.needsBody).toBe(true);
  });

  it.each([
    { images: {}, name: "is absent from the article" },
    {
      images: { "main-image": "http://images.example.com/a.jpg" },
      name: "is not HTTPS",
    },
    {
      images: { "main-image": "https://192.168.0.1/a.jpg" },
      name: "is on a private address",
    },
    { images: { "site-icon": IMAGE_URL }, name: "belongs to another source" },
  ])("omits the image and says so when it $name", ({ images }) => {
    const result = plan({
      form: {
        ...FORM,
        content: { imageSource: "main-image", pageContent: true },
      },
      images,
    });
    expect(result.blocks).toEqual(BODY);
    expect(result.imageOmitted).toBe(true);
  });

  it("ends a truncated body with an italic note", () => {
    const result = plan({
      state: { blocks: BODY, status: "ready", truncated: true },
    });
    expect(result.truncated).toBe(true);
    expect(result.blocks.slice(0, 2)).toEqual(BODY);
    expect(result.blocks.at(-1)).toEqual({
      paragraph: {
        rich_text: [
          {
            annotations: { italic: true },
            text: { content: NOTE },
            type: "text",
          },
        ],
      },
      type: "paragraph",
    });
    expect(is(NotionBlocksSchema, result.blocks)).toBe(true);
  });

  it("sends only the image when the page content is off", () => {
    const result = plan({
      form: {
        ...FORM,
        content: { imageSource: "main-image", pageContent: false },
      },
      state: { status: "idle" },
    });
    expect(result).toMatchObject({
      blocked: false,
      needsBody: false,
      truncated: false,
    });
    expect(result.blocks).toHaveLength(1);
  });

  it("sends no blocks when there is neither a body nor an image", () => {
    const result = plan({
      form: { ...FORM, content: { pageContent: false } },
      state: { status: "idle" },
    });
    expect(result.blocks).toEqual([]);
    expect(result.blocked).toBe(false);
  });

  it.each<NotionContentState>([
    { status: "idle" },
    { status: "loading" },
    { reason: "empty", status: "failed" },
    { reason: "unavailable", status: "failed" },
    { reason: "tab-changed", status: "failed" },
  ])("blocks saving while the needed body is $status", (state) => {
    expect(plan({ state }).blocked).toBe(true);
  });
});

describe("readNotionClipContent", () => {
  it("returns the blocks and whether they were truncated", async () => {
    const readNotionArticleContent = vi.fn(async () =>
      Result.succeed({ blocks: BODY, truncated: true })
    );
    await expect(
      readNotionClipContent(
        { readNotionArticleContent },
        { id: 3, url: "https://example.test/a" }
      )
    ).resolves.toEqual({ blocks: BODY, status: "ready", truncated: true });
    expect(readNotionArticleContent).toHaveBeenCalledWith({
      id: 3,
      url: "https://example.test/a",
    });
  });

  it.each(["tab-changed", "unavailable", "empty"] as const)(
    "reports a %s failure",
    async (reason) => {
      await expect(
        readNotionClipContent(
          { readNotionArticleContent: async () => Result.fail(reason) },
          { id: 3, url: "https://example.test/a" }
        )
      ).resolves.toEqual({ reason, status: "failed" });
    }
  );

  it.each([{ id: undefined, url: "https://example.test/a" }, { id: 3 }])(
    "does not read without a tab id and URL",
    async (tab) => {
      const readNotionArticleContent = vi.fn();
      await expect(
        readNotionClipContent({ readNotionArticleContent }, tab)
      ).resolves.toEqual({ reason: "unavailable", status: "failed" });
      expect(readNotionArticleContent).not.toHaveBeenCalled();
    }
  );

  it("treats a rejected read as unavailable", async () => {
    await expect(
      readNotionClipContent(
        {
          readNotionArticleContent: () =>
            Promise.reject(new Error("injection failed")),
        },
        { id: 3, url: "https://example.test/a" }
      )
    ).resolves.toEqual({ reason: "unavailable", status: "failed" });
  });
});
