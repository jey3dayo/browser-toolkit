import { t } from "@/i18n";
import type { NotionDatabaseOption } from "@/schemas/notion";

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
  dataSourceId?: string
): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return undefined;
  }
  if (!dataSourceId) {
    return trimmed;
  }
  if (trimmed === dataSourceId || trimmed === dataSourceId.slice(-8)) {
    return undefined;
  }
  const legacyName =
    removeLegacyIdentity(trimmed, dataSourceId) ??
    removeLegacyIdentity(trimmed, dataSourceId.slice(-8));
  return legacyName || trimmed;
}

export function readDestinationOptionName(
  option: Pick<
    NotionDatabaseOption,
    | "dataSourceId"
    | "identifiable"
    | "label"
    | "parentLabel"
    | "sourceName"
    | "unnamed"
  >
): string | undefined {
  const hasResolvedMetadata = option.identifiable !== undefined;
  return hasResolvedMetadata
    ? option.label.trim() || undefined
    : readDestinationName(option.label, option.dataSourceId);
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
