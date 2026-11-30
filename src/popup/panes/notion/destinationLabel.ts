import { NOTION_UNKNOWN_DESTINATION_LABEL } from "@/schemas/notion";

const BARE_SUFFIX = /^[0-9a-f]{8}$/u;
const BARE_UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;
const SUFFIXED_LABEL = /^(.+) \([0-9a-f-]{8,36}\)$/u;

export function displayDestinationLabel(label: string): string {
  const trimmed = label.trim();
  if (!trimmed || BARE_SUFFIX.test(trimmed) || BARE_UUID.test(trimmed)) {
    return NOTION_UNKNOWN_DESTINATION_LABEL;
  }
  const suffixed = SUFFIXED_LABEL.exec(trimmed);
  if (suffixed?.[1]) {
    return suffixed[1];
  }
  return trimmed;
}
