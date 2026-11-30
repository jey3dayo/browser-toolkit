import { t } from "@/i18n";
import type { NotionDatabaseOption, NotionForm } from "@/schemas/notion";
import { notionDestinationDetails } from "@/utils/notion_destination";

export function displayDestinationLabel(label?: string): string {
  return label?.trim() || t("notionPane.unknownDestination");
}

export function destinationDetails(option?: NotionDatabaseOption): string {
  return option
    ? notionDestinationDetails(
        option.label,
        option.sourceName,
        option.parentLabel
      )
    : "";
}

export function formMappingSummary(form: NotionForm): string {
  const fixedCount = form.defaults.filter(
    ({ propertyId, type }) =>
      type !== "title" && propertyId !== form.urlPropertyId
  ).length;
  return [
    t("notionPane.bookmark"),
    t(
      form.urlPropertyId
        ? "notionPane.urlColumn"
        : "notionPane.titleLinkMapping"
    ),
    t("notionPane.fixedValues", { count: fixedCount }),
  ].join(" · ");
}

export function formDestinationLabel(
  destination: NotionDatabaseOption | undefined,
  form: NotionForm
): string {
  return [
    displayDestinationLabel(destination?.label),
    destinationDetails(destination),
    formMappingSummary(form),
  ]
    .filter(Boolean)
    .join(" · ");
}
