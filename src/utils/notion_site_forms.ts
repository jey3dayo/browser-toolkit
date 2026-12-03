import type { NotionSiteForm } from "@/schemas/notion";
import {
  NOTION_SITE_FORMS_LIMIT,
  NOTION_SITE_HOST_MAX_LENGTH,
} from "@/schemas/notion";

const WEB_PROTOCOLS: ReadonlySet<string> = new Set(["http:", "https:"]);

export function notionSiteHost(url: string | undefined): string | undefined {
  if (!url) {
    return undefined;
  }
  try {
    const { hostname, protocol } = new URL(url);
    return WEB_PROTOCOLS.has(protocol) &&
      hostname &&
      hostname.length <= NOTION_SITE_HOST_MAX_LENGTH
      ? hostname
      : undefined;
  } catch {
    return undefined;
  }
}

export function notionSiteFormId(
  entries: readonly NotionSiteForm[],
  host: string | null | undefined
): string | undefined {
  return host
    ? entries.find((entry) => entry.host === host)?.formId
    : undefined;
}

export function recordNotionSiteForm(
  entries: readonly NotionSiteForm[],
  { formId, host, usedAt }: NotionSiteForm
): NotionSiteForm[] {
  return [
    { formId, host, usedAt },
    ...entries.filter((entry) => entry.host !== host),
  ]
    .sort((first, second) => second.usedAt - first.usedAt)
    .slice(0, NOTION_SITE_FORMS_LIMIT);
}
