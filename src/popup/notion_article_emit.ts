import { Result } from "@praha/byethrow";
import { safeParse } from "valibot";
import { convertChildren } from "@/popup/notion_article_drafts";
import type {
  ContainerKind,
  Draft,
  HeadingKind,
  NotionArticleContent,
} from "@/popup/notion_article_inline";
import { NotionArticleBodySnapshotSchema } from "@/schemas/notion_article_body";
import {
  NOTION_BLOCK_ARRAY_LIMIT,
  NOTION_BLOCK_NESTING_LIMIT,
  type NotionBlock,
  type NotionRichText,
} from "@/schemas/notion_blocks";

function chunkRichText(richText: NotionRichText[]): NotionRichText[][] {
  const chunks: NotionRichText[][] = [];
  for (
    let start = 0;
    start < richText.length;
    start += NOTION_BLOCK_ARRAY_LIMIT
  ) {
    chunks.push(richText.slice(start, start + NOTION_BLOCK_ARRAY_LIMIT));
  }
  return chunks.length > 0 ? chunks : [[]];
}

function paragraphBlock(richText: NotionRichText[]): NotionBlock {
  return { paragraph: { rich_text: richText }, type: "paragraph" };
}

function headingBlock(
  kind: HeadingKind,
  richText: NotionRichText[]
): NotionBlock {
  const body = { rich_text: richText };
  switch (kind) {
    case "heading_1":
      return { heading_1: body, type: kind };
    case "heading_2":
      return { heading_2: body, type: kind };
    default:
      return { heading_3: body, type: kind };
  }
}

function containerBlock(
  kind: ContainerKind,
  richText: NotionRichText[],
  children: NotionBlock[]
): NotionBlock {
  const body = {
    ...(children.length > 0 && { children }),
    rich_text: richText,
  };
  switch (kind) {
    case "bulleted_list_item":
      return { bulleted_list_item: body, type: kind };
    case "numbered_list_item":
      return { numbered_list_item: body, type: kind };
    default:
      return { quote: body, type: kind };
  }
}

function emitContainer(
  draft: Extract<Draft, { kind: ContainerKind }>,
  level: number
): NotionBlock[] {
  const [first, ...rest] = chunkRichText(draft.richText);
  const children: Draft[] = [
    ...rest.map((richText): Draft => ({ kind: "paragraph", richText })),
    ...draft.children,
  ];
  if (level >= NOTION_BLOCK_NESTING_LIMIT) {
    return [
      ...(first.length > 0 ? [containerBlock(draft.kind, first, [])] : []),
      ...emitBlocks(children, level),
    ];
  }
  const emitted = emitBlocks(children, level + 1);
  return [
    containerBlock(
      draft.kind,
      first,
      emitted.slice(0, NOTION_BLOCK_ARRAY_LIMIT)
    ),
    ...emitted.slice(NOTION_BLOCK_ARRAY_LIMIT),
  ];
}

function emitBlock(draft: Draft, level: number): NotionBlock[] {
  switch (draft.kind) {
    case "paragraph":
      return chunkRichText(draft.richText).map(paragraphBlock);
    case "heading_1":
    case "heading_2":
    case "heading_3": {
      const [first, ...rest] = chunkRichText(draft.richText);
      return [headingBlock(draft.kind, first), ...rest.map(paragraphBlock)];
    }
    case "code":
      return chunkRichText(draft.richText).map((richText) => ({
        code: { language: draft.language, rich_text: richText },
        type: "code",
      }));
    case "divider":
      return [{ divider: {}, type: "divider" }];
    case "image":
      return [
        {
          image: {
            ...(draft.caption.length > 0 && {
              caption: draft.caption.slice(0, NOTION_BLOCK_ARRAY_LIMIT),
            }),
            external: { url: draft.url },
            type: "external",
          },
          type: "image",
        },
      ];
    default:
      return emitContainer(draft, level);
  }
}

function emitBlocks(drafts: Draft[], level: number): NotionBlock[] {
  return drafts.flatMap((draft) => emitBlock(draft, level));
}

export function readNotionArticleBlocks(
  snapshot: unknown
): Result.Result<NotionArticleContent, "unavailable" | "empty"> {
  const parsed = safeParse(NotionArticleBodySnapshotSchema, snapshot);
  if (!parsed.success) {
    return Result.fail("unavailable");
  }
  const blocks = emitBlocks(convertChildren(parsed.output.nodes), 0);
  if (blocks.length === 0) {
    return Result.fail("empty");
  }
  return Result.succeed({ blocks, truncated: parsed.output.truncated });
}
