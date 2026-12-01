import { Result } from "@praha/byethrow";
import { type InferOutput, safeParse } from "valibot";
import {
  NotionApiBlockSchema,
  NotionApiDatabaseSchema,
  NotionApiPageTitleSchema,
  NotionApiSearchSchema,
  NotionApiSourceSchema,
  type NotionDatabaseDestination,
  NotionDatabaseDestinationSchema,
  type NotionDatabaseOption,
  type NotionDatabaseSchema,
  type NotionError,
} from "@/schemas/notion";
import {
  notionDestinationDetails,
  notionDestinationId,
  notionDestinationKey,
} from "@/utils/notion_destination";
import {
  classifyHttpError,
  type NotionResult,
  requestNotion,
} from "./notion_http";

const MAX_NOTION_PARENT_BLOCKS = 10;

function isSourceParentType(type: string): boolean {
  return type === "database_id" || type === "data_source_id";
}

function joinPlainText(
  parts: readonly { plain_text: string }[] | undefined
): string {
  return (
    parts
      ?.map(({ plain_text }) => plain_text)
      .join("")
      .trim() ?? ""
  );
}

type RawNotionSource = NotionDatabaseDestination & { ownTitle?: string };
type NotionDatabaseSearch = {
  incomplete: boolean;
  options: NotionDatabaseOption[];
};

type NotionDatabaseInfo = {
  parentLabel: string | undefined;
  sourceNames: Map<string, string>;
  title: string;
  url?: string;
};

async function fetchParentPageTitle(
  token: string,
  pageId: string
): Promise<string | undefined> {
  const result = await requestNotion(token, `/v1/pages/${pageId}`);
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

async function fetchContainingPageTitle(
  token: string,
  parent: InferOutput<typeof NotionApiDatabaseSchema>["parent"],
  visited = new Set<string>()
): Promise<string | undefined> {
  if (!parent || parent.type === "workspace") {
    return "";
  }
  if (parent.type === "page_id" && parent.page_id) {
    return fetchParentPageTitle(token, parent.page_id);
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
  const result = await requestNotion(token, `/v1/blocks/${blockId}`);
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
  return fetchContainingPageTitle(token, parsed.output.parent, visited);
}

async function fetchNotionDatabase(token: string, databaseId: string) {
  const result = await requestNotion(token, `/v1/databases/${databaseId}`);
  if (Result.isFailure(result) || !result.value.response.ok) {
    return;
  }
  const parsed = safeParse(NotionApiDatabaseSchema, result.value.json);
  if (
    !parsed.success ||
    parsed.output.id !== databaseId ||
    parsed.output.in_trash
  ) {
    return;
  }
  return parsed.output;
}

async function fetchNotionDatabaseInfo(
  token: string,
  databaseId: string
): Promise<NotionDatabaseInfo | undefined> {
  const database = await fetchNotionDatabase(token, databaseId);
  if (!database) {
    return undefined;
  }
  const { data_sources, parent, title, url } = database;
  const sourceNames = new Map<string, string>();
  for (const source of data_sources ?? []) {
    const name = source.name?.trim() ?? "";
    sourceNames.set(source.id, name);
  }
  const parentLabel = await fetchContainingPageTitle(token, parent);
  return { parentLabel, sourceNames, title: joinPlainText(title), url };
}

function visibleDestinationName(option: NotionDatabaseOption): string {
  const details = notionDestinationDetails(
    option.label,
    option.sourceName,
    option.parentLabel
  );
  return notionDestinationKey(option.label, details);
}

function composeDestinationLabels(
  sources: readonly RawNotionSource[],
  infos: ReadonlyMap<string, NotionDatabaseInfo | undefined>
): NotionDatabaseOption[] {
  const composed = sources.flatMap((source) => {
    const info = infos.get(source.databaseId);
    if (!(info?.title && info.sourceNames.has(source.dataSourceId))) {
      return [];
    }
    const sourceName =
      info.sourceNames.get(source.dataSourceId) || source.ownTitle;
    return [
      {
        databaseId: source.databaseId,
        dataSourceId: source.dataSourceId,
        label: info.title,
        ...(info.parentLabel && { parentLabel: info.parentLabel }),
        ...(info.url && { url: info.url }),
        ...(sourceName && { sourceName }),
      },
    ];
  });
  const visibleNameCounts = new Map<string, number>();
  for (const option of composed) {
    const visibleName = visibleDestinationName(option);
    visibleNameCounts.set(
      visibleName,
      (visibleNameCounts.get(visibleName) ?? 0) + 1
    );
  }
  return composed.filter(
    (option) => visibleNameCounts.get(visibleDestinationName(option)) === 1
  );
}

async function resolveNotionOptions(
  token: string,
  sources: readonly RawNotionSource[]
): Promise<NotionDatabaseSearch> {
  const databaseIds = [...new Set(sources.map(({ databaseId }) => databaseId))];
  const infos = new Map(
    await Promise.all(
      databaseIds.map(
        async (databaseId) =>
          [
            databaseId,
            await fetchNotionDatabaseInfo(token, databaseId),
          ] as const
      )
    )
  );
  return {
    incomplete: [...infos.values()].some(
      (info) => info?.parentLabel === undefined
    ),
    options: composeDestinationLabels(sources, infos),
  };
}

export async function resolveNotionDestinations(
  token: string,
  destinations: NotionDatabaseDestination[]
): Promise<NotionResult<NotionDatabaseOption[]>> {
  const sources = [
    ...new Map(
      destinations.map((destination) => [
        notionDestinationId(destination),
        destination,
      ])
    ).values(),
  ];
  const { options } = await resolveNotionOptions(token, sources);
  return Result.succeed(options);
}

async function finishNotionSearch(
  token: string,
  sources: Map<string, RawNotionSource>,
  error?: NotionError
): Promise<NotionResult<NotionDatabaseSearch>> {
  if (error && sources.size === 0) {
    return Result.fail(error);
  }
  const search = await resolveNotionOptions(token, [...sources.values()]);
  return Result.succeed({
    ...search,
    incomplete: search.incomplete || Boolean(error),
  });
}

async function collectNotionSources(
  token: string,
  sources: Map<string, RawNotionSource>,
  seenCursors: Set<string>,
  cursor?: string
): Promise<NotionResult<NotionDatabaseSearch>> {
  const body = JSON.stringify({
    filter: { property: "object", value: "data_source" },
    start_cursor: cursor,
  });
  const result = await requestNotion(token, "/v1/search", body);
  if (Result.isFailure(result)) {
    return finishNotionSearch(token, sources, result.error);
  }
  if (!result.value.response.ok) {
    return finishNotionSearch(
      token,
      sources,
      classifyHttpError(result.value, token)
    );
  }
  const parsed = safeParse(NotionApiSearchSchema, result.value.json);
  if (!parsed.success) {
    return finishNotionSearch(token, sources, { kind: "invalid-response" });
  }
  const { has_more, next_cursor, results } = parsed.output;
  for (const source of results) {
    const { id: dataSourceId, parent } = source;
    if (
      source.in_trash === false &&
      parent?.database_id &&
      isSourceParentType(parent.type) &&
      !sources.has(dataSourceId)
    ) {
      sources.set(dataSourceId, {
        databaseId: parent.database_id,
        dataSourceId,
        ownTitle: joinPlainText(source.title),
      });
    }
  }
  if (!has_more) {
    return finishNotionSearch(token, sources);
  }
  if (!next_cursor || seenCursors.has(next_cursor)) {
    return finishNotionSearch(token, sources, { kind: "invalid-response" });
  }
  seenCursors.add(next_cursor);
  return collectNotionSources(token, sources, seenCursors, next_cursor);
}

export function listNotionDatabases(
  token: string
): Promise<NotionResult<NotionDatabaseSearch>> {
  return collectNotionSources(token, new Map(), new Set());
}

export async function getNotionDatabaseSchema(
  token: string,
  destination: NotionDatabaseDestination,
  includeDatabaseUrl = false
): Promise<NotionResult<NotionDatabaseSchema>> {
  const target = safeParse(NotionDatabaseDestinationSchema, destination);
  if (!target.success) {
    return Result.fail({ kind: "invalid-request" });
  }
  const { databaseId, dataSourceId } = target.output;
  const result = await requestNotion(token, `/v1/data_sources/${dataSourceId}`);
  if (Result.isFailure(result)) {
    return result;
  }
  if (!result.value.response.ok) {
    return Result.fail(classifyHttpError(result.value, token));
  }
  const parsed = safeParse(NotionApiSourceSchema, result.value.json);
  if (!parsed.success) {
    return Result.fail({ kind: "invalid-response" });
  }
  const source = parsed.output;
  if (
    source.id !== dataSourceId ||
    source.parent.database_id !== databaseId ||
    !isSourceParentType(source.parent.type) ||
    source.in_trash ||
    source.properties.filter(({ type }) => type === "title").length !== 1
  ) {
    return Result.fail({ kind: "unavailable-destination" });
  }
  if (
    new Set(source.properties.map(({ id }) => id)).size !==
    source.properties.length
  ) {
    return Result.fail({ kind: "invalid-response" });
  }
  const databaseUrl = includeDatabaseUrl
    ? (await fetchNotionDatabase(token, databaseId))?.url
    : undefined;
  return Result.succeed({
    databaseId,
    dataSourceId,
    properties: source.properties,
    ...(databaseUrl && { databaseUrl }),
  });
}
