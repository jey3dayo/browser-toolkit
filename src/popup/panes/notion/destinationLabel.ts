import { t } from "@/i18n";
import type { NotionDatabaseOption, NotionForm } from "@/schemas/notion";

function removeLegacyIdentity(
  value: string,
  identity: string
): string | undefined {
  const suffix = ` (${identity})`;
  if (!value.endsWith(suffix)) {
    return undefined;
  }
  return value.slice(0, -suffix.length).trim();
}

export function readDestinationName(
  value: string | undefined,
  legacyId?: string
): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return undefined;
  }
  if (!legacyId) {
    return trimmed;
  }
  if (trimmed === legacyId || trimmed === legacyId.slice(-8)) {
    return undefined;
  }
  const legacyName =
    removeLegacyIdentity(trimmed, legacyId) ??
    removeLegacyIdentity(trimmed, legacyId.slice(-8));
  return legacyName || trimmed;
}

export function normalizeDestinationOption(
  option: NotionDatabaseOption
): NotionDatabaseOption {
  if (option.identifiable !== undefined) {
    return { ...option, label: option.label.trim() };
  }
  return {
    ...option,
    label: readDestinationName(option.label, option.dataSourceId) ?? "",
    parentLabel: readDestinationName(option.parentLabel, option.databaseId),
    sourceName: readDestinationName(option.sourceName, option.dataSourceId),
  };
}

export function displayDestinationLabel(
  label: string,
  dataSourceId?: string
): string {
  return (
    readDestinationName(label, dataSourceId) ??
    t("notionPane.unknownDestination")
  );
}

export function displaySavedDestinationLabel(
  form: Pick<
    NotionForm,
    "dataSourceId" | "destinationLabel" | "destinationLabelResolved"
  >
): string {
  return displayDestinationLabel(
    form.destinationLabel,
    form.destinationLabelResolved ? undefined : form.dataSourceId
  );
}
