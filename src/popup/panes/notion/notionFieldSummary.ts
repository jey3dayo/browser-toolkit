import { t } from "@/i18n";
import type {
  NotionFieldSource,
  NotionForm,
  NotionProperty,
  NotionPropertyValue,
} from "@/schemas/notion";

function choiceNames(
  property: NotionProperty,
  value: NotionPropertyValue["value"]
): string {
  const options = "options" in property ? property.options : [];
  const ids = Array.isArray(value) ? value : [value];
  return ids
    .filter((id) => id !== "")
    .map(
      (id) =>
        options.find((option) => option.id === id)?.name ??
        t("settings.notion.unknownChoice")
    )
    .join("、");
}

function fixedValueText(
  property: NotionProperty,
  entry: NotionPropertyValue | undefined
): string {
  if (property.type === "checkbox") {
    return t(
      entry?.value === true ? "notionPane.checkboxOn" : "notionPane.checkboxOff"
    );
  }
  const value = entry?.value;
  if (value === undefined || typeof value === "boolean") {
    return "";
  }
  return property.type === "select" ||
    property.type === "status" ||
    property.type === "multi_select"
    ? choiceNames(property, value)
    : (Array.isArray(value) ? value.join("、") : value).trim();
}

function fixedSummary(text: string): string {
  return text
    ? t("settings.notion.summary.fixed", { value: text })
    : t("settings.notion.summary.fixedUnset");
}

function withFallback(source: NotionFieldSource, fallback: string): string {
  const label = t(`notionPane.source.${source}`);
  return fallback
    ? t("settings.notion.summary.withFallback", {
        source: label,
        value: fallback,
      })
    : label;
}

export function summarizeFieldSource(
  source: NotionFieldSource,
  property: NotionProperty,
  entry: NotionPropertyValue | undefined
): string {
  switch (source) {
    case "none":
      return t("settings.notion.summary.none");
    case "fixed":
      return fixedSummary(fixedValueText(property, entry));
    case "page-title":
      return withFallback(source, fixedValueText(property, entry));
    default:
      return t(`notionPane.source.${source}`);
  }
}

export function summarizeTitle(
  source: NotionFieldSource,
  title: string
): string {
  switch (source) {
    case "fixed":
      return fixedSummary(title.trim());
    case "page-title":
      return withFallback(source, title.trim());
    default:
      return t(`notionPane.source.${source}`);
  }
}

export function summarizeUrl({
  columnName,
  needsColumn,
}: {
  columnName?: string;
  needsColumn: boolean;
}): string {
  if (needsColumn) {
    return t("settings.notion.chooseUrlProperty");
  }
  return columnName
    ? t("notionPane.originMapping", { name: columnName })
    : t("notionPane.titleLinkMapping");
}

export function summarizeCover(source: NotionForm["coverSource"]): string {
  return source
    ? t(`notionPane.source.${source}`)
    : t("settings.notion.summary.coverNone");
}
