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
  requestNotionAs,
} from "./notion_http";
import type { NotionRequestPriority } from "./notion_request_lane";

const MAX_NOTION_PARENT_BLOCKS = 10;
const FIRST_SEARCH_PAGE_SIZE = 20;
const SEARCH_PAGE_SIZE = 100;
const PREVIEW_DATABASE_LIMIT = 5;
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

type NotionApiDatabase = InferOutput<typeof NotionApiDatabaseSchema>;
type NotionApiParent = NotionApiDatabase["parent"];
type RawNotionSource = NotionDatabaseDestination & {
  databaseParent?: NotionApiParent;
  ownTitle?: string;
};
export type NotionDatabaseSearch = {
  hasMore?: true;
  failure?: NotionError;
  incomplete: boolean;
  options: NotionDatabaseOption[];
};
export type NotionDiscovery = {
  expand?: () => NotionDiscovery;
  candidates: Promise<
    NotionResult<NotionDatabaseSearch & { resolving: boolean }>
  >;
  settled: Promise<NotionResult<NotionDatabaseSearch>>;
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

type RequestOrigin = {
  priority: NotionRequestPriority;
  signal?: AbortSignal;
};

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

type ParentPageTitles = Map<string, Promise<string | undefined>>;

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

async function fetchContainingPageTitle(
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
type DiscoveryReport = RequestOrigin & {
  record?: RecordDiscoveryDiagnostic;
  reportFailure?: ReportRequestFailure;
};

async function fetchNotionDatabase(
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

function describeNotionDatabase({
  data_sources,
  title,
  url,
}: NotionApiDatabase): Omit<NotionDatabaseInfo, "parentLabel"> {
  const sourceNames = new Map<string, string>();
  for (const source of data_sources ?? []) {
    sourceNames.set(source.id, source.name?.trim() ?? "");
  }
  return { sourceNames, title: joinPlainText(title), url };
}

function recordUnresolvedParent(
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

async function fetchNotionDatabaseInfo(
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

function countVisibleNames(
  options: readonly NotionDatabaseOption[]
): Map<string, number> {
  const counts = new Map<string, number>();
  for (const option of options) {
    const visibleName = visibleDestinationName(option);
    counts.set(visibleName, (counts.get(visibleName) ?? 0) + 1);
  }
  return counts;
}

function collidingOptions(
  options: readonly NotionDatabaseOption[]
): NotionDatabaseOption[] {
  const counts = countVisibleNames(options);
  return options.filter(
    (option) => (counts.get(visibleDestinationName(option)) ?? 0) > 1
  );
}

export function omitAmbiguousDestinations<T extends NotionDatabaseOption>(
  options: readonly T[],
  record?: RecordDiscoveryDiagnostic
): T[] {
  const visibleNameCounts = countVisibleNames(options);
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
  report: DiscoveryReport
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
  destinations: NotionDatabaseDestination[],
  priority: NotionRequestPriority = "foreground"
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
      priority,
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

function standaloneOptions(
  sources: readonly RawNotionSource[]
): Map<string, NotionDatabaseOption> {
  const sourceCounts = new Map<string, number>();
  for (const { databaseId } of sources) {
    sourceCounts.set(databaseId, (sourceCounts.get(databaseId) ?? 0) + 1);
  }
  const options = new Map<string, NotionDatabaseOption>();
  for (const { databaseId, dataSourceId, ownTitle } of sources) {
    if (ownTitle && sourceCounts.get(databaseId) === 1) {
      options.set(dataSourceId, { databaseId, dataSourceId, label: ownTitle });
    }
  }
  return options;
}

type FetchedNotionDatabase = {
  info: NotionDatabaseInfo;
  parent: NotionApiParent;
};

async function fetchNotionDatabaseDetail(
  token: string,
  databaseId: string,
  { priority, record, reportFailure, signal }: DiscoveryReport
): Promise<FetchedNotionDatabase | undefined> {
  const database = await fetchNotionDatabase(
    token,
    databaseId,
    { priority, signal },
    record,
    reportFailure
  );
  return (
    database && {
      info: { ...describeNotionDatabase(database), parentLabel: undefined },
      parent: database.parent,
    }
  );
}

async function labelParent(
  token: string,
  databaseId: string,
  parent: NotionApiParent,
  titles: ParentPageTitles,
  { priority, record, signal }: DiscoveryReport
): Promise<string | undefined> {
  const parentLabel = await fetchContainingPageTitle(token, parent, titles, {
    priority,
    signal,
  });
  if (parentLabel === undefined) {
    recordUnresolvedParent(record, databaseId, parent);
  }
  return parentLabel;
}

async function resolveDatabaseParentLabel(
  token: string,
  databaseId: string,
  knownParents: ReadonlyMap<string, NotionApiParent>,
  titles: ParentPageTitles,
  report: DiscoveryReport
): Promise<string | undefined> {
  if (knownParents.has(databaseId)) {
    return labelParent(
      token,
      databaseId,
      knownParents.get(databaseId),
      titles,
      report
    );
  }
  const database = await fetchNotionDatabase(
    token,
    databaseId,
    report,
    report.record,
    report.reportFailure
  );
  return (
    database && labelParent(token, databaseId, database.parent, titles, report)
  );
}

async function addParentLabelsToCollisions(
  token: string,
  options: readonly NotionDatabaseOption[],
  knownParents: ReadonlyMap<string, NotionApiParent>,
  report: DiscoveryReport,
  titles: ParentPageTitles = new Map(),
  parentLabels: ReadonlyMap<string, string | undefined> = new Map()
): Promise<{ options: NotionDatabaseOption[]; unresolved: boolean }> {
  const labeled = options.map((option) => {
    const parentLabel = parentLabels.get(option.databaseId);
    return parentLabel ? { ...option, parentLabel } : option;
  });
  const pending = [
    ...new Set(collidingOptions(labeled).map(({ databaseId }) => databaseId)),
  ].filter((databaseId) => !parentLabels.has(databaseId));
  if (pending.length === 0) {
    return {
      options: labeled,
      unresolved: [...parentLabels.values()].includes(undefined),
    };
  }
  const resolved = await Promise.all(
    pending.map(
      async (databaseId) =>
        [
          databaseId,
          await resolveDatabaseParentLabel(
            token,
            databaseId,
            knownParents,
            titles,
            report
          ),
        ] as const
    )
  );
  return addParentLabelsToCollisions(
    token,
    options,
    knownParents,
    report,
    titles,
    new Map([...parentLabels, ...resolved])
  );
}

async function resolveSearchedOptions(
  token: string,
  sources: readonly RawNotionSource[],
  report: DiscoveryReport,
  databases: Map<string, FetchedNotionDatabase | undefined>,
  titles: ParentPageTitles
): Promise<{ incomplete: boolean; options: NotionDatabaseOption[] }> {
  const standalone = standaloneOptions(sources);
  const detailed = sources.filter(
    ({ dataSourceId }) => !standalone.has(dataSourceId)
  );
  const missing = [
    ...new Set(detailed.map(({ databaseId }) => databaseId)),
  ].filter((databaseId) => !databases.has(databaseId));
  await Promise.all(
    missing.map(async (databaseId) => {
      const database = await fetchNotionDatabaseDetail(
        token,
        databaseId,
        report
      );
      databases.set(databaseId, database);
    })
  );
  const detailedOptions = new Map(
    composeDestinationLabels(
      detailed,
      new Map([...databases].map(([id, database]) => [id, database?.info])),
      report.record
    ).map((option) => [option.dataSourceId, option])
  );
  const knownParents = new Map<string, NotionApiParent>();
  for (const { databaseId, databaseParent } of sources) {
    if (databaseParent && !knownParents.has(databaseId)) {
      knownParents.set(databaseId, databaseParent);
    }
  }
  for (const [databaseId, database] of databases) {
    if (database) {
      knownParents.set(databaseId, database.parent);
    }
  }
  const { options, unresolved } = await addParentLabelsToCollisions(
    token,
    sources.flatMap(
      ({ dataSourceId }) =>
        standalone.get(dataSourceId) ?? detailedOptions.get(dataSourceId) ?? []
    ),
    knownParents,
    report,
    titles
  );
  return {
    incomplete: unresolved || [...databases.values()].includes(undefined),
    options,
  };
}

async function finishNotionSearch(
  token: string,
  origin: RequestOrigin,
  sources: Map<string, RawNotionSource>,
  record: RecordDiscoveryDiagnostic | undefined,
  databases: Map<string, FetchedNotionDatabase | undefined>,
  titles: ParentPageTitles,
  error?: NotionError
): Promise<NotionResult<NotionDatabaseSearch>> {
  if (error && sources.size === 0) {
    return Result.fail(error);
  }
  const failures = error ? [error] : [];
  const search = await resolveSearchedOptions(
    token,
    [...sources.values()],
    {
      ...origin,
      record,
      reportFailure: (reported) => failures.push(reported),
    },
    databases,
    titles
  );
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
    const { database_parent, id: dataSourceId, parent } = source;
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
        databaseParent: database_parent,
        dataSourceId,
        ownTitle: joinPlainText(source.title),
      });
    }
  }
}

async function searchNotionPage(
  token: string,
  { priority, signal }: RequestOrigin,
  page: number,
  record: RecordDiscoveryDiagnostic | undefined,
  query: string | undefined,
  cursor?: string
): Promise<NotionResult<InferOutput<typeof NotionApiSearchSchema>>> {
  const body = JSON.stringify({
    ...(query !== undefined && { query }),
    filter: { property: "object", value: "data_source" },
    page_size: cursor === undefined ? FIRST_SEARCH_PAGE_SIZE : SEARCH_PAGE_SIZE,
    start_cursor: cursor,
  });
  const result = await requestNotionAs(
    priority,
    token,
    "/v1/search",
    body,
    signal
  );
  if (Result.isFailure(result)) {
    record?.({
      errorKind: result.error.kind,
      page,
      reason: "search-request-failed",
    });
    return result;
  }
  if (!result.value.response.ok) {
    const error = classifyHttpError(result.value, token);
    record?.({
      errorKind: error.kind,
      page,
      reason: "search-request-failed",
      status: result.value.response.status,
    });
    return Result.fail(error);
  }
  const parsed = safeParse(NotionApiSearchSchema, result.value.json);
  if (!parsed.success) {
    record?.({ page, reason: "search-invalid-response" });
    return Result.fail({ kind: "invalid-response" });
  }
  return Result.succeed(parsed.output);
}

type SearchPageOutcome = { error?: NotionError; nextCursor?: string };

function readSearchPage(
  searched: NotionResult<InferOutput<typeof NotionApiSearchSchema>>,
  sources: Map<string, RawNotionSource>,
  seenCursors: Set<string>,
  page: number,
  record: RecordDiscoveryDiagnostic | undefined
): SearchPageOutcome {
  if (Result.isFailure(searched)) {
    return { error: searched.error };
  }
  const { has_more, next_cursor, results } = searched.value;
  addSearchSources(results, sources, page, record);
  if (!has_more) {
    return {};
  }
  if (!next_cursor || seenCursors.has(next_cursor)) {
    record?.({ page, reason: "search-invalid-cursor" });
    return { error: { kind: "invalid-response" } };
  }
  seenCursors.add(next_cursor);
  return { nextCursor: next_cursor };
}

async function collectRemainingSources(
  readPage: (cursor: string) => Promise<SearchPageOutcome>,
  { error, nextCursor }: SearchPageOutcome
): Promise<NotionError | undefined> {
  if (error || nextCursor === undefined) {
    return error;
  }
  const next = await readPage(nextCursor);
  return collectRemainingSources(readPage, next);
}

function firstPageCandidates(
  sources: ReadonlyMap<string, RawNotionSource>,
  { error, nextCursor }: SearchPageOutcome
): NotionResult<NotionDatabaseSearch & { resolving: boolean }> {
  if (error && sources.size === 0) {
    return Result.fail(error);
  }
  const standalone = standaloneOptions([...sources.values()]);
  const options = omitAmbiguousDestinations([...standalone.values()]);
  const failure = error ? firstConnectionFailure([error]) : undefined;
  return Result.succeed({
    ...(failure && { failure }),
    incomplete: Boolean(error),
    options,
    resolving:
      nextCursor !== undefined ||
      standalone.size < sources.size ||
      options.length < standalone.size,
  });
}

function previewSources(sources: Map<string, RawNotionSource>) {
  const candidates = firstPageCandidates(sources, {});
  if (Result.isSuccess(candidates) && !candidates.value.resolving) {
    return sources;
  }
  const databases = new Set(
    [...sources.values()]
      .map((source) => source.databaseId)
      .slice(0, PREVIEW_DATABASE_LIMIT)
  );
  return new Map(
    [...sources].filter(([, source]) => databases.has(source.databaseId))
  );
}

type DiscoveryOptions = {
  preview?: boolean;
  signal?: AbortSignal;
  rememberSchemas?: (
    schemas: NotionDatabaseSchema[],
    fetchedAt: number
  ) => Promise<void>;
};

export function discoverNotionDatabases(
  token: string,
  query?: string,
  { preview, rememberSchemas, signal }: DiscoveryOptions = {}
): NotionDiscovery {
  const diagnostics = createDiscoveryDiagnostics();
  const record = diagnostics?.record;
  const sources = new Map<string, RawNotionSource>();
  const seenCursors = new Set<string>();
  const readPage = async (cursor?: string) => {
    const page = seenCursors.size + 1;
    const fetchedAt = Date.now();
    const priority = cursor === undefined ? "foreground" : "background";
    const searched = await searchNotionPage(
      token,
      { priority, signal },
      page,
      record,
      query,
      cursor
    );
    if (page === 1 && rememberSchemas && Result.isSuccess(searched)) {
      const schemas = searched.value.results.flatMap((source) => {
        if (!(source.parent?.database_id && source.properties)) {
          return [];
        }
        const schema = readNotionSourceSchema(source, {
          databaseId: source.parent.database_id,
          dataSourceId: source.id,
        });
        return Result.isSuccess(schema) ? [schema.value] : [];
      });
      if (schemas.length > 0) {
        await rememberSchemas(schemas, fetchedAt);
      }
    }
    return readSearchPage(searched, sources, seenCursors, page, record);
  };
  const firstPage = readPage().then((outcome) => ({
    outcome,
    visible: preview ? previewSources(sources) : sources,
  }));
  const candidates = firstPage.then(({ outcome, visible }) =>
    firstPageCandidates(visible, preview ? { error: outcome.error } : outcome)
  );
  const databases = new Map<string, FetchedNotionDatabase | undefined>();
  const titles: ParentPageTitles = new Map();
  const finish = (limited: boolean) =>
    firstPage.then(async ({ outcome, visible }) => {
      const error = limited
        ? outcome.error
        : await collectRemainingSources(readPage, outcome);
      const result = await finishNotionSearch(
        token,
        { priority: "background", signal },
        limited ? visible : sources,
        record,
        databases,
        titles,
        error
      );
      diagnostics?.log(
        sources,
        Result.isSuccess(result) ? result.value.options.length : 0
      );
      return limited &&
        (outcome.nextCursor || visible.size < sources.size) &&
        Result.isSuccess(result)
        ? Result.succeed<NotionDatabaseSearch>({
            ...result.value,
            hasMore: true,
          })
        : result;
    });
  const settled = finish(Boolean(preview));
  const expand = () => ({
    candidates: settled.then((result) =>
      Result.isSuccess(result)
        ? Result.succeed({ ...result.value, resolving: true })
        : result
    ),
    settled: finish(false),
  });
  return { candidates, settled, ...(preview && { expand }) };
}

export function listNotionDatabases(
  token: string
): Promise<NotionResult<NotionDatabaseSearch>> {
  return discoverNotionDatabases(token).settled;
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
  return readNotionSourceSchema(json, { databaseId, dataSourceId });
}

function readNotionSourceSchema(
  json: unknown,
  { databaseId, dataSourceId }: NotionDatabaseDestination
): NotionResult<NotionSourceSchema> {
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
  destination: NotionDatabaseDestination,
  priority: NotionRequestPriority = "foreground"
): Promise<NotionResult<NotionSourceSchema>> {
  const target = safeParse(NotionDatabaseDestinationSchema, destination);
  if (!target.success) {
    return Result.fail({ kind: "invalid-request" });
  }
  const result = await requestNotionAs(
    priority,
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
  includeDatabaseUrl = false,
  priority: NotionRequestPriority = "foreground"
): Promise<NotionResult<NotionDatabaseSchema>> {
  const schema = await fetchNotionSourceSchema(token, destination, priority);
  if (Result.isFailure(schema)) {
    return schema;
  }
  const databaseUrl = includeDatabaseUrl
    ? (
        await fetchNotionDatabase(token, schema.value.databaseId, {
          priority: "foreground",
        })
      )?.url
    : undefined;
  return Result.succeed({
    ...schema.value,
    ...(databaseUrl && { databaseUrl }),
  });
}
