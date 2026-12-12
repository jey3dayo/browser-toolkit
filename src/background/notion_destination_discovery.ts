import { Result } from "@praha/byethrow";
import { type InferOutput, safeParse } from "valibot";
import {
  NotionApiSearchSchema,
  type NotionDatabaseSchema,
  type NotionError,
} from "@/schemas/notion";
import {
  createDiscoveryDiagnostics,
  type RecordDiscoveryDiagnostic,
} from "./notion_destination_diagnostics";
import {
  isSourceParentType,
  joinPlainText,
  type ParentPageTitles,
  type RawNotionSource,
  type RequestOrigin,
} from "./notion_destination_fetch";
import {
  firstConnectionFailure,
  omitAmbiguousDestinations,
} from "./notion_destination_labels";
import {
  type FetchedNotionDatabase,
  finishNotionSearch,
  type NotionDatabaseSearch,
  standaloneOptions,
} from "./notion_destination_resolve";
import { readNotionSourceSchema } from "./notion_destination_schema";
import {
  classifyHttpError,
  type NotionResult,
  requestNotionAs,
} from "./notion_http";

const FIRST_SEARCH_PAGE_SIZE = 20;
const SEARCH_PAGE_SIZE = 100;
const PREVIEW_DATABASE_LIMIT = 5;

export type NotionDiscovery = {
  expand?: () => NotionDiscovery;
  candidates: Promise<
    NotionResult<NotionDatabaseSearch & { resolving: boolean }>
  >;
  settled: Promise<NotionResult<NotionDatabaseSearch>>;
};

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
        icon: source.icon,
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
