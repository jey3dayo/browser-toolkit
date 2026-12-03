import type { IconName } from "@/components/icon";
import { t } from "@/i18n";
import type {
  NotionFieldSource,
  NotionForm,
  NotionProperty,
  NotionPropertyValue,
} from "@/schemas/notion";

type PageSource = Exclude<NotionFieldSource, "fixed" | "none" | "at-save">;

export type NotionRowValue =
  | { fallback?: string; icon: IconName; kind: "page"; label: string }
  | { kind: "fixed"; values: string[] }
  | { kind: "unset"; label?: string }
  | { kind: "none"; label: string }
  | { kind: "choose"; label: string };

const PAGE_SOURCE_ICONS: Record<PageSource, IconName> = {
  author: "user",
  "author-avatar": "circle-user",
  "main-image": "image",
  "page-description": "text",
  "page-title": "type",
  "publication-date": "calendar",
  "site-icon": "globe",
  url: "link",
};

function filled(values: readonly string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}

export function pageValue(
  source: PageSource,
  fallback: readonly string[] = []
): NotionRowValue {
  const text = filled(fallback).join("、");
  return {
    ...(text ? { fallback: text } : {}),
    icon: PAGE_SOURCE_ICONS[source],
    kind: "page",
    label: t(`notionPane.source.${source}`),
  };
}

export function fixedValue(values: readonly string[]): NotionRowValue {
  const texts = filled(values);
  return texts.length > 0
    ? { kind: "fixed", values: texts }
    : { kind: "unset" };
}

export function isChoiceProperty({ type }: NotionProperty): boolean {
  return type === "select" || type === "status" || type === "multi_select";
}

function choiceNames(
  property: NotionProperty,
  value: NotionPropertyValue["value"]
): string[] {
  const options = "options" in property ? property.options : [];
  const ids = Array.isArray(value) ? value : [value];
  return ids
    .filter((id) => id !== "")
    .map(
      (id) =>
        options.find((option) => option.id === id)?.name ??
        t("settings.notion.unknownChoice")
    );
}

function fixedTexts(
  property: NotionProperty,
  entry: NotionPropertyValue | undefined
): string[] {
  if (property.type === "checkbox") {
    return [
      t(
        entry?.value === true
          ? "notionPane.checkboxOn"
          : "notionPane.checkboxOff"
      ),
    ];
  }
  const value = entry?.value;
  if (value === undefined || typeof value === "boolean") {
    return [];
  }
  if (isChoiceProperty(property)) {
    return choiceNames(property, value);
  }
  return Array.isArray(value) ? value : [value];
}

function sourceValue(
  source: NotionFieldSource,
  fixed: readonly string[],
  choice = false
): NotionRowValue {
  switch (source) {
    case "none":
      return {
        kind: "none",
        label: t(
          choice ? "notionPane.noSelection" : "settings.notion.summary.none"
        ),
      };
    case "at-save":
      return { kind: "choose", label: t("settings.notion.summary.atSave") };
    case "fixed":
      return choice && filled(fixed).length === 0
        ? { kind: "unset", label: t("notionPane.noSelection") }
        : fixedValue(fixed);
    case "page-title":
      return pageValue(source, fixed);
    default:
      return pageValue(source);
  }
}

export function fieldRowValue(
  source: NotionFieldSource,
  property: NotionProperty,
  entry: NotionPropertyValue | undefined
): NotionRowValue {
  return sourceValue(
    source,
    fixedTexts(property, entry),
    isChoiceProperty(property)
  );
}

export function titleRowValue(
  source: NotionFieldSource,
  title: string
): NotionRowValue {
  return sourceValue(source, [title]);
}

export function urlRowName({
  columnName,
  needsColumn,
}: {
  columnName?: string;
  needsColumn: boolean;
}): string {
  if (needsColumn) {
    return t("settings.notion.chooseUrlProperty");
  }
  return columnName ?? t("settings.notion.titleLinkDestination");
}

export function urlRowValue(fallbackUrl: string): NotionRowValue {
  return pageValue("url", [fallbackUrl]);
}

export function coverRowValue(
  source: NotionForm["coverSource"]
): NotionRowValue {
  return source
    ? pageValue(source)
    : { kind: "none", label: t("settings.notion.summary.coverNone") };
}
