import { t } from "@/i18n";
import {
  clipActionLabel,
  formContentSummary,
} from "@/popup/panes/notion/notionFormContentSettings";
import {
  type NotionDatabaseOption,
  type NotionForm,
  notionFormContent,
} from "@/schemas/notion";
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
    clipActionLabel(form.clipAction),
    t(
      form.urlPropertyId
        ? "notionPane.urlColumn"
        : "notionPane.titleLinkMapping"
    ),
    t("notionPane.fixedValues", { count: fixedCount }),
    form.coverSource && t("notionPane.cover"),
    ...(form.clipAction === "webpage-content"
      ? formContentSummary(notionFormContent(form))
      : []),
    form.detectExistingPages && t("notionPane.detectionEnabled"),
  ]
    .filter(Boolean)
    .join(" · ");
}

export function formDestinationSummary(
  destination: NotionDatabaseOption | undefined,
  form: NotionForm,
  comparison?: string
): string {
  return [destinationDetails(destination), formMappingSummary(form), comparison]
    .filter(Boolean)
    .join(" · ");
}

export function formDestinationLabel(
  destination: NotionDatabaseOption | undefined,
  form: NotionForm,
  comparison?: string
): string {
  return [
    displayDestinationLabel(destination?.label),
    formDestinationSummary(destination, form, comparison),
  ]
    .filter(Boolean)
    .join(" · ");
}
