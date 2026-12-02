import { is } from "valibot";
import type { IconName } from "@/components/icon";
import { t } from "@/i18n";
import {
  fixedValue,
  type NotionRowValue,
  pageValue,
} from "@/popup/panes/notion/notionFieldSummary";
import {
  NOTION_IMAGE_SOURCES,
  NotionExternalFileUrlSchema,
  type NotionFormBlock,
  NotionFormBlockTextSchema,
  NotionWebUrlSchema,
} from "@/schemas/notion";

export const PAGE_CONTENT_ROW_ID = "page-content";
export const FORM_BLOCK_IMAGE_SOURCES = [
  ...NOTION_IMAGE_SOURCES,
  "fixed",
] as const;
export const FORM_BLOCK_LINK_SOURCES = ["url", "fixed"] as const;
export type FormBlockSource =
  | (typeof FORM_BLOCK_IMAGE_SOURCES)[number]
  | (typeof FORM_BLOCK_LINK_SOURCES)[number];

export type FormBlockRow = { block: NotionFormBlock; id: string };
export type ContentRow = FormBlockRow | { block?: undefined; id: string };

const BLOCK_ICONS: Record<NotionFormBlock["type"], IconName> = {
  bookmark: "link",
  divider: "minus",
  image: "image",
  paragraph: "text",
};

export function formBlockIcon(type: NotionFormBlock["type"]): IconName {
  return BLOCK_ICONS[type];
}

export function formBlockRows(
  blocks: readonly NotionFormBlock[] = []
): FormBlockRow[] {
  return blocks.map((block) => ({ block, id: crypto.randomUUID() }));
}

export function newFormBlock(type: NotionFormBlock["type"]): NotionFormBlock {
  switch (type) {
    case "paragraph":
      return { position: "after", text: "", type };
    case "image":
      return { position: "after", source: "main-image", type };
    case "bookmark":
      return { position: "after", source: "url", type };
    default:
      return { position: "after", type };
  }
}

export function contentRows(rows: readonly FormBlockRow[]): ContentRow[] {
  return [
    ...rows.filter(({ block }) => block.position === "before"),
    { id: PAGE_CONTENT_ROW_ID },
    ...rows.filter(({ block }) => block.position === "after"),
  ];
}

export function reorderFormBlockRows(
  ordered: readonly ContentRow[]
): FormBlockRow[] {
  const pageContent = ordered.findIndex(({ block }) => !block);
  return ordered.flatMap(({ block, id }, index) =>
    block
      ? [
          {
            block: {
              ...block,
              position: index < pageContent ? "before" : "after",
            },
            id,
          },
        ]
      : []
  );
}

export function normalizeFormBlock(block: NotionFormBlock): NotionFormBlock {
  const { position } = block;
  switch (block.type) {
    case "paragraph":
      return { position, text: block.text, type: block.type };
    case "image":
      return block.source === "fixed"
        ? { position, source: block.source, type: block.type, url: block.url }
        : { position, source: block.source, type: block.type };
    case "bookmark":
      return block.source === "fixed"
        ? { position, source: block.source, type: block.type, url: block.url }
        : { position, source: block.source, type: block.type };
    default:
      return { position, type: block.type };
  }
}

export function formBlockErrors(
  rows: readonly FormBlockRow[]
): Map<string, string> {
  const errors = new Map<string, string>();
  for (const { block, id } of rows) {
    if (
      block.type === "paragraph" &&
      !is(NotionFormBlockTextSchema, block.text)
    ) {
      errors.set(id, t("settings.notion.blockTextError"));
    }
    if (
      block.type === "image" &&
      block.source === "fixed" &&
      !is(NotionExternalFileUrlSchema, block.url)
    ) {
      errors.set(id, t("notionPane.format.files"));
    }
    if (
      block.type === "bookmark" &&
      block.source === "fixed" &&
      !is(NotionWebUrlSchema, block.url)
    ) {
      errors.set(id, t("notionPane.format.url"));
    }
  }
  return errors;
}

function fixedSummary(value: string): string {
  const text = value.trim();
  return text
    ? t("settings.notion.summary.fixed", { value: text })
    : t("settings.notion.summary.fixedUnset");
}

export function formBlockSummary(block: NotionFormBlock): string {
  switch (block.type) {
    case "paragraph":
      return block.text.trim() || t("notionPane.block.empty");
    case "image":
    case "bookmark":
      return block.source === "fixed"
        ? fixedSummary(block.url)
        : t(`notionPane.source.${block.source}`);
    default:
      return "";
  }
}

export function formBlockValue(
  block: NotionFormBlock
): NotionRowValue | undefined {
  switch (block.type) {
    case "paragraph":
      return fixedValue([block.text]);
    case "image":
    case "bookmark":
      return block.source === "fixed"
        ? fixedValue([block.url])
        : pageValue(block.source);
    default:
      return;
  }
}

export function pageContentValue(saved: boolean): NotionRowValue {
  return saved
    ? {
        icon: "file-text",
        kind: "page",
        label: t("settings.notion.pageContentRowOn"),
      }
    : { kind: "none", label: t("settings.notion.pageContentRowOff") };
}

export function describeFormBlock(block: NotionFormBlock): string {
  const type = t(`notionPane.block.type.${block.type}`);
  const value = formBlockSummary(block);
  return t(`notionPane.block.${block.position}`, {
    block: value ? t("notionPane.block.detail", { type, value }) : type,
  });
}
