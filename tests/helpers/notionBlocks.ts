import { Result } from "@praha/byethrow";
import { safeParse } from "valibot";
import { expect } from "vite-plus/test";
import type { NotionArticleBodyNode } from "@/schemas/notion_article_body";
import {
  type NotionBlock,
  NotionBlocksSchema,
  type NotionRichText,
} from "@/schemas/notion_blocks";

export function el(
  tag: string,
  children: NotionArticleBodyNode[] = [],
  extra: { href?: string; language?: string; src?: string } = {}
): NotionArticleBodyNode {
  return { children, tag, ...extra };
}

export function snapshot(nodes: NotionArticleBodyNode[], truncated = false) {
  return { nodes, truncated };
}

export function text(
  content: string,
  annotations?: NotionRichText["annotations"]
): NotionRichText {
  return {
    ...(annotations && { annotations }),
    text: { content },
    type: "text",
  };
}

export function paragraph(...richText: NotionRichText[]): NotionBlock {
  return { paragraph: { rich_text: richText }, type: "paragraph" };
}

export function successValue<T, E>(result: Result.Result<T, E>): T {
  if (Result.isFailure(result)) {
    throw new Error(`Expected success but got ${String(result.error)}`);
  }
  return result.value;
}

export function expectValidBlocks(blocks: NotionBlock[]) {
  const parsed = safeParse(NotionBlocksSchema, blocks);
  expect(parsed.issues).toBeUndefined();
}

export function flattenText(richText: NotionRichText[]): string {
  return richText.map((part) => part.text.content).join("");
}
