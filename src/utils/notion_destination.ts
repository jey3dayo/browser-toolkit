import type { NotionDatabaseDestination } from "@/schemas/notion";

export function notionDestinationId({
  databaseId,
  dataSourceId,
}: NotionDatabaseDestination): string {
  return `${databaseId}/${dataSourceId}`;
}

export function notionDatabaseUrl({
  databaseId,
  url,
}: NotionDatabaseDestination & { url?: string }): string {
  return url ?? `https://www.notion.so/${databaseId.replaceAll("-", "")}`;
}

export function normalizeNotionDestinationText(text: string): string {
  return text.replace(/[ \t\r\n]+/gu, " ").replace(/^ | $/gu, "");
}

export function notionDestinationDetails(
  label: string,
  sourceName: string | undefined,
  parentLabel: string | undefined
): string {
  const visibleLabel = normalizeNotionDestinationText(label);
  const details = [sourceName, parentLabel]
    .filter((name): name is string => Boolean(name))
    .filter((name) => normalizeNotionDestinationText(name) !== visibleLabel);
  return [...new Set(details)].join(" · ");
}

export function notionDestinationKey(label: string, details: string): string {
  return JSON.stringify([
    normalizeNotionDestinationText(label),
    normalizeNotionDestinationText(details),
  ]);
}
