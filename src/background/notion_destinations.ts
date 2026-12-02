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
  createDiscoveryDiagnostics,
  type RecordDiscoveryDiagnostic,
} from "./notion_destination_diagnostics";
import {
  type ApiResponse,
  classifyHttpError,
  type NotionResult,
  requestNotion,
} from "./notion_http";

const MAX_NOTION_PARENT_BLOCKS = 10;
const CONNECTION_FAILURE_KINDS = [
  "unauthorized",
  "rate-limited",
  "overloaded",
  "network",
] as const satisfies readonly NotionError["kind"][];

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
  failure?: NotionError;
  incomplete: boolean;
  options: NotionDatabaseOption[];
};
type NotionLabeledOptions = {
  options: NotionDatabaseOption[];
  unlabeledDatabases: ReadonlySet<string>;
};
export type NotionNamedDestinations = NotionLabeledOptions & {
  failure?: NotionError;
  unreachableDatabases: ReadonlySet<string>;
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

type ParentPageTitles = Map<string, Promise<string | undefined>>;

function fetchParentPageTitleOnce(
  token: string,
  pageId: string,
  titles: ParentPageTitles
): Promise<string | undefined> {
  const known = titles.get(pageId);
  if (known) {
    return known;
  }
  const title = fetchParentPageTitle(token, pageId);
  titles.set(pageId, title);
  return title;
}

async function fetchContainingPageTitle(
  token: string,
  parent: InferOutput<typeof NotionApiDatabaseSchema>["parent"],
  titles: ParentPageTitles,
  visited = new Set<string>()
): Promise<string | undefined> {
  if (!parent || parent.type === "workspace") {
    return "";
  }
  if (parent.type === "page_id" && parent.page_id) {
    return fetchParentPageTitleOnce(token, parent.page_id, titles);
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
  return fetchContainingPageTitle(token, parsed.output.parent, titles, visited);
}

type ReportRequestFailure = (error: NotionError, databaseId: string) => void;
type DiscoveryReport = {
  record?: RecordDiscoveryDiagnostic;
  reportFailure?: ReportRequestFailure;
};

async function fetchNotionDatabase(
  token: string,
  databaseId: string,
  record?: RecordDiscoveryDiagnostic,
  reportFailure?: ReportRequestFailure
) {
  const result = await requestNotion(token, `/v1/databases/${databaseId}`);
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

async function fetchNotionDatabaseInfo(
  token: string,
  databaseId: string,
  titles: ParentPageTitles,
  { record, reportFailure }: DiscoveryReport
): Promise<NotionDatabaseInfo | undefined> {
  const database = await fetchNotionDatabase(
    token,
    databaseId,
    record,
    reportFailure
  );
  if (!database) {
    return undefined;
  }
  const { data_sources, parent, title, url } = database;
  const sourceNames = new Map<string, string>();
  for (const source of data_sources ?? []) {
    const name = source.name?.trim() ?? "";
    sourceNames.set(source.id, name);
  }
  const parentLabel = await fetchContainingPageTitle(token, parent, titles);
  const databaseName = joinPlainText(title);
  if (parentLabel === undefined) {
    record?.({
      databaseId,
      parentType: diagnosticParentType(parent?.type),
      reason: "parent-label-unresolved",
    });
  }
  return { parentLabel, sourceNames, title: databaseName, url };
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
  infos: ReadonlyMap<string, NotionDatabaseInfo | undefined>,
  record?: RecordDiscoveryDiagnostic
): NotionDatabaseOption[] {
  return sources.flatMap((source) => {
    const info = infos.get(source.databaseId);
    if (!info) {
      return [];
    }
    if (!(info.title && info.sourceNames.has(source.dataSourceId))) {
      record?.({
        databaseId: source.databaseId,
        dataSourceId: source.dataSourceId,
        reason: info.title
          ? "source-missing-from-database"
          : "database-title-empty",
      });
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
}

export function omitAmbiguousDestinations<T extends NotionDatabaseOption>(
  options: readonly T[],
  record?: RecordDiscoveryDiagnostic
): T[] {
  const visibleNameCounts = new Map<string, number>();
  for (const option of options) {
    const visibleName = visibleDestinationName(option);
    visibleNameCounts.set(
      visibleName,
      (visibleNameCounts.get(visibleName) ?? 0) + 1
    );
  }
  return options.filter((option) => {
    const count = visibleNameCounts.get(visibleDestinationName(option)) ?? 0;
    if (count > 1) {
      record?.({
        collisionCount: count - 1,
        databaseId: option.databaseId,
        dataSourceId: option.dataSourceId,
        reason: "display-name-collision",
      });
    }
    return count === 1;
  });
}

function isConnectionFailure({ kind }: NotionError): boolean {
  return CONNECTION_FAILURE_KINDS.some((connection) => connection === kind);
}

function firstConnectionFailure(
  failures: readonly NotionError[]
): NotionError | undefined {
  return CONNECTION_FAILURE_KINDS.flatMap((kind) =>
    failures.filter((failure) => failure.kind === kind)
  ).at(0);
}

async function resolveNotionOptions(
  token: string,
  sources: readonly RawNotionSource[],
  report: DiscoveryReport = {}
): Promise<NotionLabeledOptions & { incomplete: boolean }> {
  const databaseIds = [...new Set(sources.map(({ databaseId }) => databaseId))];
  const titles: ParentPageTitles = new Map();
  const infos = new Map(
    await Promise.all(
      databaseIds.map(
        async (databaseId) =>
          [
            databaseId,
            await fetchNotionDatabaseInfo(token, databaseId, titles, report),
          ] as const
      )
    )
  );
  return {
    incomplete: [...infos.values()].some(
      (info) => info?.parentLabel === undefined
    ),
    options: composeDestinationLabels(sources, infos, report.record),
    unlabeledDatabases: new Set(
      [...infos]
        .filter(([, info]) => info && info.parentLabel === undefined)
        .map(([databaseId]) => databaseId)
    ),
  };
}

export async function resolveNotionDestinations(
  token: string,
  destinations: NotionDatabaseDestination[]
): Promise<NotionNamedDestinations> {
  const sources = [
    ...new Map(
      destinations.map((destination) => [
        notionDestinationId(destination),
        destination,
      ])
    ).values(),
  ];
  const failures: { databaseId: string; error: NotionError }[] = [];
  const { options, unlabeledDatabases } = await resolveNotionOptions(
    token,
    sources,
    {
      reportFailure: (error, databaseId) =>
        failures.push({ databaseId, error }),
    }
  );
  const failure = firstConnectionFailure(failures.map(({ error }) => error));
  return {
    ...(failure && { failure }),
    options,
    unlabeledDatabases,
    unreachableDatabases: new Set(
      failures
        .filter(({ error }) => isConnectionFailure(error))
        .map(({ databaseId }) => databaseId)
    ),
  };
}

async function finishNotionSearch(
  token: string,
  sources: Map<string, RawNotionSource>,
  record: RecordDiscoveryDiagnostic | undefined,
  error?: NotionError
): Promise<NotionResult<NotionDatabaseSearch>> {
  if (error && sources.size === 0) {
    return Result.fail(error);
  }
  const failures = error ? [error] : [];
  const search = await resolveNotionOptions(token, [...sources.values()], {
    record,
    reportFailure: (reported) => failures.push(reported),
  });
  const failure = firstConnectionFailure(failures);
  return Result.succeed({
    ...(failure && { failure }),
    incomplete: search.incomplete || Boolean(error),
    options: omitAmbiguousDestinations(search.options, record),
  });
}

function addSearchSources(
  results: InferOutput<typeof NotionApiSearchSchema>["results"],
  sources: Map<string, RawNotionSource>,
  page: number,
  record: RecordDiscoveryDiagnostic | undefined
): void {
  for (const source of results) {
    const { id: dataSourceId, parent } = source;
    if (
      source.in_trash !== false ||
      !parent?.database_id ||
      !isSourceParentType(parent.type)
    ) {
      if (record) {
        const trashReason = source.in_trash
          ? "search-source-in-trash"
          : "search-source-trash-status-missing";
        record({
          databaseId: parent?.database_id,
          dataSourceId,
          page,
          reason:
            source.in_trash === false
              ? "search-source-parent-invalid"
              : trashReason,
        });
      }
      continue;
    }
    if (!sources.has(dataSourceId)) {
      sources.set(dataSourceId, {
        databaseId: parent.database_id,
        dataSourceId,
        ownTitle: joinPlainText(source.title),
      });
    }
  }
}

async function collectNotionSources(
  token: string,
  sources: Map<string, RawNotionSource>,
  seenCursors: Set<string>,
  record: RecordDiscoveryDiagnostic | undefined,
  cursor?: string
): Promise<NotionResult<NotionDatabaseSearch>> {
  const page = seenCursors.size + 1;
  const body = JSON.stringify({
    filter: { property: "object", value: "data_source" },
    start_cursor: cursor,
  });
  const result = await requestNotion(token, "/v1/search", body);
  if (Result.isFailure(result)) {
    record?.({
      errorKind: result.error.kind,
      page,
      reason: "search-request-failed",
    });
    return finishNotionSearch(token, sources, record, result.error);
  }
  if (!result.value.response.ok) {
    const error = classifyHttpError(result.value, token);
    record?.({
      errorKind: error.kind,
      page,
      reason: "search-request-failed",
      status: result.value.response.status,
    });
    return finishNotionSearch(token, sources, record, error);
  }
  const parsed = safeParse(NotionApiSearchSchema, result.value.json);
  if (!parsed.success) {
    record?.({ page, reason: "search-invalid-response" });
    return finishNotionSearch(token, sources, record, {
      kind: "invalid-response",
    });
  }
  const { has_more, next_cursor, results } = parsed.output;
  addSearchSources(results, sources, page, record);
  if (!has_more) {
    return finishNotionSearch(token, sources, record);
  }
  if (!next_cursor || seenCursors.has(next_cursor)) {
    record?.({ page, reason: "search-invalid-cursor" });
    return finishNotionSearch(token, sources, record, {
      kind: "invalid-response",
    });
  }
  seenCursors.add(next_cursor);
  return collectNotionSources(token, sources, seenCursors, record, next_cursor);
}

export async function listNotionDatabases(
  token: string
): Promise<NotionResult<NotionDatabaseSearch>> {
  const diagnostics = createDiscoveryDiagnostics();
  const sources = new Map<string, RawNotionSource>();
  const result = await collectNotionSources(
    token,
    sources,
    new Set(),
    diagnostics?.record
  );
  diagnostics?.log(
    sources,
    Result.isSuccess(result) ? result.value.options.length : 0
  );
  return result;
}

type NotionSourceSchema = Pick<
  NotionDatabaseSchema,
  "databaseId" | "dataSourceId" | "properties"
>;

export function parseNotionSourceSchema(
  { json, response }: ApiResponse,
  token: string,
  { databaseId, dataSourceId }: NotionDatabaseDestination,
  privateValues: readonly string[] = []
): NotionResult<NotionSourceSchema> {
  if (!response.ok) {
    return Result.fail(
      classifyHttpError({ json, response }, token, privateValues)
    );
  }
  const parsed = safeParse(NotionApiSourceSchema, json);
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
  return Result.succeed({
    databaseId,
    dataSourceId,
    properties: source.properties,
  });
}

export async function fetchNotionSourceSchema(
  token: string,
  destination: NotionDatabaseDestination
): Promise<NotionResult<NotionSourceSchema>> {
  const target = safeParse(NotionDatabaseDestinationSchema, destination);
  if (!target.success) {
    return Result.fail({ kind: "invalid-request" });
  }
  const result = await requestNotion(
    token,
    `/v1/data_sources/${target.output.dataSourceId}`
  );
  if (Result.isFailure(result)) {
    return result;
  }
  return parseNotionSourceSchema(result.value, token, target.output);
}

export async function getNotionDatabaseSchema(
  token: string,
  destination: NotionDatabaseDestination,
  includeDatabaseUrl = false
): Promise<NotionResult<NotionDatabaseSchema>> {
  const schema = await fetchNotionSourceSchema(token, destination);
  if (Result.isFailure(schema)) {
    return schema;
  }
  const databaseUrl = includeDatabaseUrl
    ? (await fetchNotionDatabase(token, schema.value.databaseId))?.url
    : undefined;
  return Result.succeed({
    ...schema.value,
    ...(databaseUrl && { databaseUrl }),
  });
}
