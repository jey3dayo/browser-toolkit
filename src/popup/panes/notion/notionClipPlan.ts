import { Result } from "@praha/byethrow";
import { is } from "valibot";
import type { NotionArticleMetadata } from "@/popup/notion_article";
import type { NotionArticleContent } from "@/popup/notion_article_blocks";
import type { NotionTabInput } from "@/popup/panes/notion/notionClipInput";
import type { PopupRuntime } from "@/popup/runtime";
import {
  type NotionClipAction,
  NotionExternalFileUrlSchema,
  type NotionForm,
  type NotionFormBlock,
  NotionWebUrlSchema,
  notionFormContent,
} from "@/schemas/notion";
import type { NotionBlock } from "@/schemas/notion_blocks";

export type NotionContentFailure = "tab-changed" | "unavailable" | "empty";

export type NotionContentState =
  | { status: "idle" | "loading" }
  | ({ status: "ready" } & NotionArticleContent)
  | { status: "failed"; reason: NotionContentFailure };

export type NotionClipContent = {
  action: NotionClipAction;
  initialAction: NotionClipAction;
  state: NotionContentState;
};

type NotionContentPlan = {
  blocked: boolean;
  blocks: NotionBlock[];
  blocksOmitted: number;
  imageOmitted: boolean;
  needsBody: boolean;
  truncated: boolean;
};

export type NotionClipContentView = {
  action: NotionClipAction;
  changeAction: (action: NotionClipAction) => void;
  plan: NotionContentPlan;
  reselect: (returnTo: HTMLElement) => void;
  retry: () => void;
  state: NotionContentState;
  tab?: NotionTabInput;
};

export const IDLE_CONTENT_STATE: NotionContentState = { status: "idle" };

export const NO_CONTENT_PLAN: NotionContentPlan = {
  blocked: false,
  blocks: [],
  blocksOmitted: 0,
  imageOmitted: false,
  needsBody: false,
  truncated: false,
};

function imageBlock(url: string): NotionBlock {
  return {
    image: { external: { url }, type: "external" },
    type: "image",
  };
}

function truncationBlock(text: string): NotionBlock {
  return {
    paragraph: {
      rich_text: [
        {
          annotations: { italic: true },
          text: { content: text },
          type: "text",
        },
      ],
    },
    type: "paragraph",
  };
}

function addedBlock(
  block: NotionFormBlock,
  images: NotionArticleMetadata["images"],
  pageUrl: string
): NotionBlock | undefined {
  switch (block.type) {
    case "paragraph":
      return {
        paragraph: {
          rich_text: [{ text: { content: block.text }, type: "text" }],
        },
        type: "paragraph",
      };
    case "image": {
      const url = block.source === "fixed" ? block.url : images?.[block.source];
      return is(NotionExternalFileUrlSchema, url) ? imageBlock(url) : undefined;
    }
    case "bookmark": {
      const url = block.source === "fixed" ? block.url : pageUrl;
      return is(NotionWebUrlSchema, url)
        ? { bookmark: { url }, type: "bookmark" }
        : undefined;
    }
    default:
      return { divider: {}, type: "divider" };
  }
}

export function planNotionClipContent({
  action,
  form,
  images,
  pageUrl,
  state,
  truncationNote,
}: {
  action: NotionClipAction;
  form: NotionForm;
  images: NotionArticleMetadata["images"];
  pageUrl: string;
  state: NotionContentState;
  truncationNote: string;
}): NotionContentPlan {
  if (action !== "webpage-content") {
    return NO_CONTENT_PLAN;
  }
  const { blocks: formBlocks = [], imageSource } = notionFormContent(form);
  const added = formBlocks.map((formBlock) => ({
    block: addedBlock(formBlock, images, pageUrl),
    position: formBlock.position,
  }));
  const addedAt = (target: NotionFormBlock["position"]) =>
    added.flatMap(({ block, position }) =>
      block && position === target ? [block] : []
    );
  const imageUrl = imageSource ? images?.[imageSource] : undefined;
  const image = is(NotionExternalFileUrlSchema, imageUrl)
    ? imageUrl
    : undefined;
  const body = state.status === "ready" ? state : undefined;
  const truncated = Boolean(body?.truncated);
  return {
    blocked: state.status !== "ready",
    blocks: [
      ...(image ? [imageBlock(image)] : []),
      ...addedAt("before"),
      ...(body?.blocks ?? []),
      ...(truncated ? [truncationBlock(truncationNote)] : []),
      ...addedAt("after"),
    ],
    blocksOmitted: added.filter(({ block }) => !block).length,
    imageOmitted: Boolean(imageSource) && !image,
    needsBody: true,
    truncated,
  };
}

const EXCERPT_MAX_LENGTH = 600;
const WHITESPACE_RUN = /\s+/gu;

const BLANK_GRAPHEME = /^[\s\u200B-\u200D\u2060\uFEFF]+$/u;
const ZERO_WIDTH = /[\u200B-\u200D\u2060\uFEFF]/gu;

const GRAPHEMES = new Intl.Segmenter(undefined, { granularity: "grapheme" });

function graphemesOf(text: string): string[] {
  return Array.from(GRAPHEMES.segment(text), ({ segment }) => segment);
}

function withoutIsolatedZeroWidth(text: string): string {
  return graphemesOf(text)
    .map((grapheme) =>
      BLANK_GRAPHEME.test(grapheme)
        ? grapheme.replace(ZERO_WIDTH, "")
        : grapheme
    )
    .join("");
}

function cutAtGrapheme(text: string): string {
  return graphemesOf(text).slice(0, EXCERPT_MAX_LENGTH).join("");
}

export function clipContentExcerpt(
  state: NotionContentState
): string | undefined {
  if (state.status !== "ready") {
    return undefined;
  }
  for (const block of state.blocks) {
    if (block.type !== "paragraph") {
      continue;
    }
    const text = withoutIsolatedZeroWidth(
      block.paragraph.rich_text.map(({ text: { content } }) => content).join("")
    )
      .replace(WHITESPACE_RUN, " ")
      .trim();
    if (text) {
      return text.length > EXCERPT_MAX_LENGTH ? cutAtGrapheme(text) : text;
    }
  }
  return undefined;
}

export async function readNotionClipContent(
  runtime: Pick<PopupRuntime, "readNotionArticleContent">,
  { id, url }: NotionTabInput
): Promise<NotionContentState> {
  if (id === undefined || !url) {
    return { reason: "unavailable", status: "failed" };
  }
  try {
    const result = await runtime.readNotionArticleContent({ id, url });
    return Result.isSuccess(result)
      ? { ...result.value, status: "ready" }
      : { reason: result.error, status: "failed" };
  } catch {
    return { reason: "unavailable", status: "failed" };
  }
}
