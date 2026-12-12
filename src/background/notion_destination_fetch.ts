import { Result } from "@praha/byethrow";
import { type InferOutput, safeParse } from "valibot";
import {
  NotionApiBlockSchema,
  NotionApiDatabaseSchema,
  NotionApiPageTitleSchema,
  NotionApiSourceIdentitySchema,
  type NotionDatabaseDestination,
  type NotionDestinationIcon,
  type NotionError,
} from "@/schemas/notion";
import type { RecordDiscoveryDiagnostic } from "./notion_destination_diagnostics";
import { classifyHttpError, requestNotionAs } from "./notion_http";
import type { NotionRequestPriority } from "./notion_request_lane";

const MAX_NOTION_PARENT_BLOCKS = 10;

export function isSourceParentType(type: string): boolean {
  return type === "database_id" || type === "data_source_id";
}

export function joinPlainText(
  parts: readonly { plain_text: string }[] | undefined
): string {
  return (
    parts
      ?.map(({ plain_text }) => plain_text)
      .join("")
      .trim() ?? ""
  );
}

export type NotionApiDatabase = InferOutput<typeof NotionApiDatabaseSchema>;
export type NotionApiParent = NotionApiDatabase["parent"];
export type RawNotionSource = NotionDatabaseDestination & {
  databaseParent?: NotionApiParent;
  icon?: NotionDestinationIcon;
  ownTitle?: string;
};

export type NotionDatabaseInfo = {
  icon?: NotionDestinationIcon;
  parentLabel: string | undefined;
  sourceNames: Map<string, string>;
  title: string;
  url?: string;
};

export type RequestOrigin = {
  priority: NotionRequestPriority;
  signal?: AbortSignal;
};

export async function fetchNotionSourceIcon(
  token: string,
  { databaseId, dataSourceId }: NotionDatabaseDestination,
  { priority, signal }: RequestOrigin
): Promise<NotionDestinationIcon | undefined> {
  const result = await requestNotionAs(
    priority,
    token,
    `/v1/data_sources/${dataSourceId}`,
    undefined,
    signal
  );
  if (Result.isFailure(result) || !result.value.response.ok) {
    return undefined;
  }
  const { success, output } = safeParse(
    NotionApiSourceIdentitySchema,
    result.value.json
  );
  return success &&
    output.id === dataSourceId &&
    output.parent.database_id === databaseId &&
    isSourceParentType(output.parent.type) &&
    !output.in_trash
    ? output.icon
    : undefined;
}

async function fetchParentPageTitle(
  token: string,
  pageId: string,
  { priority, signal }: RequestOrigin
): Promise<string | undefined> {
  const result = await requestNotionAs(
    priority,
    token,
    `/v1/pages/${pageId}`,
    undefined,
    signal
  );
  if (Result.isFailure(result) || !result.value.response.ok) {
    return undefined;
  }
  const parsed = safeParse(NotionApiPageTitleSchema, result.value.json);
  if (!parsed.success || parsed.output.id !== pageId) {
    return undefined;
  }
  for (const property of Object.values(parsed.output.properties)) {
    if (property.type === "title") {
      return joinPlainText(property.title);
    }
  }
  return "";
}

export type ParentPageTitles = Map<string, Promise<string | undefined>>;

function fetchParentPageTitleOnce(
  token: string,
  pageId: string,
  titles: ParentPageTitles,
  origin: RequestOrigin
): Promise<string | undefined> {
  const known = titles.get(pageId);
  if (known) {
    return known;
  }
  const title = fetchParentPageTitle(token, pageId, origin);
  titles.set(pageId, title);
  return title;
}

export async function fetchContainingPageTitle(
  token: string,
  parent: NotionApiParent,
  titles: ParentPageTitles,
  origin: RequestOrigin,
  visited = new Set<string>()
): Promise<string | undefined> {
  if (!parent || parent.type === "workspace") {
    return "";
  }
  if (parent.type === "page_id" && parent.page_id) {
    return fetchParentPageTitleOnce(token, parent.page_id, titles, origin);
  }
  const blockId = parent.block_id;
  if (
    parent.type !== "block_id" ||
    !blockId ||
    visited.has(blockId) ||
    visited.size >= MAX_NOTION_PARENT_BLOCKS
  ) {
    return undefined;
  }
  visited.add(blockId);
  const result = await requestNotionAs(
    origin.priority,
    token,
    `/v1/blocks/${blockId}`,
    undefined,
    origin.signal
  );
  if (Result.isFailure(result) || !result.value.response.ok) {
    return undefined;
  }
  const parsed = safeParse(NotionApiBlockSchema, result.value.json);
  if (
    !parsed.success ||
    parsed.output.id !== blockId ||
    parsed.output.in_trash
  ) {
    return undefined;
  }
  return fetchContainingPageTitle(
    token,
    parsed.output.parent,
    titles,
    origin,
    visited
  );
}

type ReportRequestFailure = (error: NotionError, databaseId: string) => void;
export type DiscoveryReport = RequestOrigin & {
  record?: RecordDiscoveryDiagnostic;
  reportFailure?: ReportRequestFailure;
};

export async function fetchNotionDatabase(
  token: string,
  databaseId: string,
  { priority, signal }: RequestOrigin,
  record?: RecordDiscoveryDiagnostic,
  reportFailure?: ReportRequestFailure
) {
  const result = await requestNotionAs(
    priority,
    token,
    `/v1/databases/${databaseId}`,
    undefined,
    signal
  );
  if (Result.isFailure(result)) {
    record?.({
      databaseId,
      errorKind: result.error.kind,
      reason: "database-request-failed",
    });
    reportFailure?.(result.error, databaseId);
    return;
  }
  if (!result.value.response.ok) {
    record?.({
      databaseId,
      errorKind: "http",
      reason: "database-request-failed",
      status: result.value.response.status,
    });
    reportFailure?.(classifyHttpError(result.value, token), databaseId);
    return;
  }
  const parsed = safeParse(NotionApiDatabaseSchema, result.value.json);
  if (!parsed.success) {
    record?.({ databaseId, reason: "database-invalid-response" });
    return;
  }
  if (parsed.output.id !== databaseId) {
    record?.({ databaseId, reason: "database-id-mismatch" });
    return;
  }
  if (parsed.output.in_trash) {
    record?.({
      databaseId,
      reason: "database-in-trash",
    });
    return;
  }
  return parsed.output;
}

function diagnosticParentType(type: string | undefined) {
  switch (type) {
    case "page_id":
    case "block_id":
    case "database_id":
    case "data_source_id":
      return type;
    default:
      return "unknown";
  }
}

export function describeNotionDatabase({
  data_sources,
  icon,
  title,
  url,
}: NotionApiDatabase): Omit<NotionDatabaseInfo, "parentLabel"> {
  const sourceNames = new Map<string, string>();
  for (const source of data_sources ?? []) {
    sourceNames.set(source.id, source.name?.trim() ?? "");
  }
  return { icon, sourceNames, title: joinPlainText(title), url };
}

export function recordUnresolvedParent(
  record: RecordDiscoveryDiagnostic | undefined,
  databaseId: string,
  parent: NotionApiParent
): void {
  record?.({
    databaseId,
    parentType: diagnosticParentType(parent?.type),
    reason: "parent-label-unresolved",
  });
}

export async function fetchNotionDatabaseInfo(
  token: string,
  databaseId: string,
  titles: ParentPageTitles,
  { priority, record, reportFailure, signal }: DiscoveryReport
): Promise<NotionDatabaseInfo | undefined> {
  const origin = { priority, signal };
  const database = await fetchNotionDatabase(
    token,
    databaseId,
    origin,
    record,
    reportFailure
  );
  if (!database) {
    return undefined;
  }
  const parentLabel = await fetchContainingPageTitle(
    token,
    database.parent,
    titles,
    origin
  );
  if (parentLabel === undefined) {
    recordUnresolvedParent(record, databaseId, database.parent);
  }
  return { ...describeNotionDatabase(database), parentLabel };
}
