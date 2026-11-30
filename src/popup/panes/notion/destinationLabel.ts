import { t } from "@/i18n";

const BARE_ID =
  /^(?:[0-9a-f]{8}|[0-9a-f]{32}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/iu;
const SUFFIXED_LABEL = /^(.+) \([0-9a-f-]{8,36}\)$/iu;

export function readDestinationName(
  value: string | undefined
): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  const trimmed = value.trim();
  const suffixed = SUFFIXED_LABEL.exec(trimmed);
  const name = suffixed?.[1]?.trim() ?? trimmed;
  return name && !BARE_ID.test(name) ? name : undefined;
}

export function displayDestinationLabel(label: string): string {
  return readDestinationName(label) ?? t("notionPane.unknownDestination");
}
