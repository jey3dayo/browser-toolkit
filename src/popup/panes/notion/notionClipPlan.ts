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
  state: NotionContentState;
};

type NotionContentPlan = {
  blocked: boolean;
  blocks: NotionBlock[];
  imageOmitted: boolean;
  needsBody: boolean;
  truncated: boolean;
};

export type NotionClipContentView = {
  action: NotionClipAction;
  changeAction: (action: NotionClipAction) => void;
  plan: NotionContentPlan;
  reselect: () => void;
  retry: () => void;
  state: NotionContentState;
};

export const IDLE_CONTENT_STATE: NotionContentState = { status: "idle" };

export const NO_CONTENT_PLAN: NotionContentPlan = {
  blocked: false,
  blocks: [],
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

export function planNotionClipContent({
  action,
  form,
  images,
  state,
  truncationNote,
}: {
  action: NotionClipAction;
  form: NotionForm;
  images: NotionArticleMetadata["images"];
  state: NotionContentState;
  truncationNote: string;
}): NotionContentPlan {
  if (action !== "webpage-content") {
    return NO_CONTENT_PLAN;
  }
  const { imageSource, pageContent } = notionFormContent(form);
  const imageUrl = imageSource ? images?.[imageSource] : undefined;
  const image = is(NotionExternalFileUrlSchema, imageUrl)
    ? imageUrl
    : undefined;
  const body = pageContent && state.status === "ready" ? state : undefined;
  const truncated = Boolean(body?.truncated);
  return {
    blocked: pageContent && state.status !== "ready",
    blocks: [
      ...(image ? [imageBlock(image)] : []),
      ...(body?.blocks ?? []),
      ...(truncated ? [truncationBlock(truncationNote)] : []),
    ],
    imageOmitted: Boolean(imageSource) && !image,
    needsBody: pageContent,
    truncated,
  };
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
