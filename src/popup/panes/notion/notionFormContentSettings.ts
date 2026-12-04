import { type TranslationKey, t } from "@/i18n";
import type { NotionEditSection } from "@/popup/panes";
import { normalizeFormBlock } from "@/popup/panes/notion/notionFormBlocks";
import {
  type NotionClipAction,
  type NotionForm,
  type NotionFormContent,
  type NotionImageSource,
  notionFormContent,
} from "@/schemas/notion";

const NEW_FORM_SETTINGS = {
  clipAction: "webpage-content",
  content: { imageSource: "main-image", pageContent: true },
  coverSource: "main-image",
  detectExistingPages: true,
} satisfies {
  clipAction: NotionClipAction;
  content: NotionFormContent;
  coverSource: NotionImageSource;
  detectExistingPages: boolean;
};

export function initialFormSettings(form?: NotionForm): {
  clipAction: NotionClipAction;
  content: NotionFormContent;
  coverSource?: NotionImageSource;
  detectExistingPages: boolean;
} {
  return form
    ? {
        clipAction: form.clipAction,
        content: notionFormContent(form),
        coverSource: form.coverSource,
        detectExistingPages: form.detectExistingPages,
      }
    : NEW_FORM_SETTINGS;
}

const CLIP_ACTION_LABEL: Record<NotionClipAction, TranslationKey> = {
  bookmark: "notionPane.clipAction.bookmark",
  "webpage-content": "notionPane.clipAction.webpageContent",
};

export function clipActionLabel(action: NotionClipAction): string {
  return t(CLIP_ACTION_LABEL[action]);
}

export function savesOnlyProperties(content: NotionFormContent): boolean {
  return !(
    content.pageContent ||
    content.imageSource ||
    content.blocks?.length
  );
}

export function clipActionDescription(
  action: NotionClipAction,
  content: NotionFormContent
): string | undefined {
  if (action === "bookmark" || content.pageContent) {
    return undefined;
  }
  return t(
    savesOnlyProperties(content)
      ? "notionPane.clipAction.description.webpageEmpty"
      : "notionPane.clipAction.description.webpageBlocks"
  );
}

export function contentEditLink(formAction: NotionClipAction): {
  label: string;
  section?: NotionEditSection;
} {
  return formAction === "webpage-content"
    ? { label: t("notionPane.content.editSettings"), section: "content" }
    : { label: t("notionPane.content.editForm") };
}

export function storedFormContent(
  content: NotionFormContent
): NotionFormContent | undefined {
  const blocks = (content.blocks ?? []).map(normalizeFormBlock);
  if (content.pageContent && !content.imageSource && blocks.length === 0) {
    return undefined;
  }
  return {
    pageContent: content.pageContent,
    ...(content.imageSource && { imageSource: content.imageSource }),
    ...(blocks.length > 0 && { blocks }),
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
    content.blocks?.length
      ? t("notionPane.summary.blocks", { count: content.blocks.length })
      : "",
  ].filter(Boolean);
}
