import { type TranslationKey, t } from "@/i18n";
import type { NotionClipAction, NotionFormContent } from "@/schemas/notion";

const CLIP_ACTION_LABEL: Record<NotionClipAction, TranslationKey> = {
  bookmark: "notionPane.clipAction.bookmark",
  "webpage-content": "notionPane.clipAction.webpageContent",
};

export function clipActionLabel(action: NotionClipAction): string {
  return t(CLIP_ACTION_LABEL[action]);
}

export function storedFormContent(
  content: NotionFormContent
): NotionFormContent | undefined {
  if (content.pageContent && !content.imageSource) {
    return undefined;
  }
  return {
    pageContent: content.pageContent,
    ...(content.imageSource && { imageSource: content.imageSource }),
  };
}

export function formContentSummary(content: NotionFormContent): string[] {
  return [
    content.pageContent ? "" : t("notionPane.summary.noBody"),
    content.imageSource
      ? t("notionPane.summary.contentImage", {
          source: t(`notionPane.source.${content.imageSource}`),
        })
      : "",
  ].filter(Boolean);
}
