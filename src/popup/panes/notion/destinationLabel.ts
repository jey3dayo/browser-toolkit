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
import {
  notionDestinationDetails,
  notionDestinationId,
} from "@/utils/notion_destination";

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

function chosenAtSaveCount(form: NotionForm): number {
  return (
    form.fieldSources?.filter(({ source }) => source === "at-save").length ?? 0
  );
}

function assignmentSummaryParts(
  form: NotionForm,
  skipEmpty = false
): (string | false | undefined)[] {
  const fixedCount = form.defaults.filter(
    ({ propertyId, type }) =>
      type !== "title" && propertyId !== form.urlPropertyId
  ).length;
  const atSaveCount = chosenAtSaveCount(form);
  return [
    t(
      form.urlPropertyId
        ? "notionPane.urlColumn"
        : "notionPane.titleLinkMapping"
    ),
    !(skipEmpty && fixedCount === 0) &&
      t("notionPane.fixedValues", { count: fixedCount }),
    atSaveCount > 0 && t("notionPane.atSaveFields", { count: atSaveCount }),
    form.coverSource && t("notionPane.cover"),
    ...(form.clipAction === "webpage-content"
      ? formContentSummary(notionFormContent(form))
      : []),
    form.detectExistingPages && t("notionPane.detectionEnabled"),
  ];
}

export function formMappingSummary(
  form: NotionForm,
  skipEmpty = false
): string {
  return [
    clipActionLabel(form.clipAction),
    ...assignmentSummaryParts(form, skipEmpty),
  ]
    .filter(Boolean)
    .join(" · ");
}

export function formsSharingDestination(
  forms: readonly NotionForm[] | null
): ReadonlySet<string> {
  const stored = forms ?? [];
  const counts = new Map<string, number>();
  for (const form of stored) {
    const id = notionDestinationId(form);
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return new Set(
    stored
      .filter((form) => (counts.get(notionDestinationId(form)) ?? 0) > 1)
      .map(({ id }) => id)
  );
}

export function assignedFieldCount(form: NotionForm): number {
  return new Set(
    [...form.defaults, ...(form.fieldSources ?? [])]
      .filter(
        ({ propertyId, type }) =>
          type !== "title" && propertyId !== form.urlPropertyId
      )
      .map(({ propertyId }) => propertyId)
  ).size;
}

export function sharedDestinationDetail(
  form: NotionForm,
  skipEmpty = false
): string {
  const count = assignedFieldCount(form);
  const atSaveCount = chosenAtSaveCount(form);
  return [
    clipActionLabel(form.clipAction),
    !(skipEmpty && count === 0) && t("notionPane.fieldCount", { count }),
    atSaveCount > 0 && t("notionPane.atSaveFields", { count: atSaveCount }),
  ]
    .filter(Boolean)
    .join(" · ");
}

export function formDestinationSummaryWithoutClipAction(
  destination: NotionDatabaseOption | undefined,
  form: NotionForm,
  comparison?: string,
  skipEmpty = false
): string {
  return [
    destinationDetails(destination),
    ...assignmentSummaryParts(form, skipEmpty),
    comparison,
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
