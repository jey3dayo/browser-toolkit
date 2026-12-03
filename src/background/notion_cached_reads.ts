import { Result } from "@praha/byethrow";
import {
  discoverNotionDatabases,
  getNotionDatabaseSchema,
  resolveNotionDestinations,
} from "@/background/notion";
import {
  forgetLostNotionDestination,
  forgetNotionConnection,
  isFetchedWithin,
  readNotionCache,
  rememberNotionSchema,
  rememberSearchSchemas,
  updateNotionCache,
  withoutCachedDestinations,
} from "@/background/notion_cache";
import {
  type NotionDatabaseSearch,
  type NotionDiscovery,
  type NotionNamedDestinations,
  omitAmbiguousDestinations,
} from "@/background/notion_destinations";
import { notionDigest } from "@/background/notion_digest";
import type { NotionResult } from "@/background/notion_http";
import type { NotionRequestPriority } from "@/background/notion_request_lane";
import type {
  NotionDatabaseDestination,
  NotionDatabaseList,
  NotionDatabaseOption,
  NotionDatabaseSchema,
  NotionError,
  NotionRequest,
  NotionResolvedDestination,
} from "@/schemas/notion";
import {
  NOTION_NAME_TTL_MS,
  NOTION_SCHEMA_TTL_MS,
} from "@/schemas/notion_cache";
import { ignoreRejection } from "@/utils/ignore_rejection";
import { notionDestinationId } from "@/utils/notion_destination";

type RequestFor<TAction extends NotionRequest["action"]> = Extract<
  NotionRequest,
  { action: TAction }
>;

const UNREACHABLE_KINDS: readonly NotionError["kind"][] = [
  "rate-limited",
  "overloaded",
  "network",
];

function isUnreachable({ kind }: NotionError): boolean {
  return UNREACHABLE_KINDS.includes(kind);
}

function isoTime(fetchedAt: number): string {
  return new Date(fetchedAt).toISOString();
}

export function notionConnectionId(
  token: string,
  { databaseId, dataSourceId }: NotionDatabaseDestination
): Promise<string> {
  return notionDigest(["notion-destination", token, databaseId, dataSourceId]);
}

type HeldDiscovery = {
  discovery: NotionDiscovery;
  previewId?: string;
  outcome: Promise<NotionResult<NotionDatabaseSearch>>;
  query?: string;
  settled: boolean;
  token: string;
};

let heldDiscovery: HeldDiscovery | undefined;
let heldPreview: HeldDiscovery | undefined;
let heldSearch: HeldDiscovery | undefined;
const unsettledSearches = new Set<AbortController>();

export function resetNotionDiscovery(): void {
  heldDiscovery = undefined;
  heldSearch = undefined;
  heldPreview = undefined;
  unsettledSearches.clear();
}

async function rememberDiscovery(
  token: string,
  live: NotionResult<NotionDatabaseSearch>,
  persist: boolean,
  previewId?: string
): Promise<void> {
  if (Result.isFailure(live)) {
    return;
  }
  const { failure, hasMore, incomplete, options } = live.value;
  if (failure?.kind === "unauthorized") {
    await forgetNotionConnection(token);
  }
  if (persist && !incomplete) {
    const fetchedAt = Date.now();
    await updateNotionCache(token, (cache) =>
      hasMore
        ? { ...cache, preview: { fetchedAt, hasMore, options, previewId } }
        : { ...cache, candidates: { fetchedAt, options }, preview: undefined }
    );
  }
}

function holdDiscovery(
  token: string,
  query?: string,
  preview?: boolean,
  resumed?: NotionDiscovery
): HeldDiscovery {
  const previewId = preview ? crypto.randomUUID() : undefined;
  const controller = query === undefined ? undefined : new AbortController();
  const discovery =
    resumed ??
    discoverNotionDatabases(token, query, {
      preview,
      rememberSchemas: (schemas, fetchedAt) =>
        rememberSearchSchemas(token, schemas, fetchedAt),
      signal: controller?.signal,
    });
  if (controller) {
    unsettledSearches.add(controller);
  }
  const held: HeldDiscovery = {
    discovery,
    outcome: discovery.settled.then(async (live) => {
      await rememberDiscovery(token, live, query === undefined, previewId);
      return live;
    }),
    previewId,
    query,
    settled: false,
    token,
  };
  ignoreRejection(held.outcome, "Notion candidate list").then(() => {
    held.settled = true;
    if (controller) {
      unsettledSearches.delete(controller);
    }
  });
  return held;
}

function startSearch(token: string, query: string): HeldDiscovery {
  for (const controller of unsettledSearches) {
    controller.abort();
  }
  unsettledSearches.clear();
  heldSearch = holdDiscovery(token, query);
  return heldSearch;
}

function isHeldFor(
  held: HeldDiscovery | undefined,
  token: string,
  query?: string
): held is HeldDiscovery {
  return held?.token === token && held.query === query;
}

function joinOrStartSearch(token: string, query: string): HeldDiscovery {
  return isHeldFor(heldSearch, token, query) && !heldSearch.settled
    ? heldSearch
    : startSearch(token, query);
}

async function settledDatabaseList(
  { outcome }: HeldDiscovery,
  cached: Awaited<ReturnType<typeof readNotionCache>>["candidates"],
  allowStale: boolean | undefined
): Promise<NotionResult<NotionDatabaseList>> {
  const live = await outcome;
  const failure = Result.isFailure(live) ? live.error : live.value.failure;
  if (allowStale && cached && failure && isUnreachable(failure)) {
    const fetchedAt = isoTime(cached.fetchedAt);
    return Result.succeed({
      ...(cached.hasMore && { hasMore: true }),
      incomplete: false,
      options: cached.options.map((option) => ({ ...option, fetchedAt })),
      stale: { error: failure, fetchedAt },
    });
  }
  if (Result.isFailure(live)) {
    return live;
  }
  const { hasMore, incomplete, options } = live.value;
  return Result.succeed({ ...(hasMore && { hasMore }), incomplete, options });
}

async function answerHeldDiscovery(
  held: HeldDiscovery,
  settle: boolean | undefined,
  cached: Awaited<ReturnType<typeof readNotionCache>>["candidates"],
  allowStale: boolean | undefined
): Promise<NotionResult<NotionDatabaseList>> {
  if (!settle) {
    const first = await held.discovery.candidates;
    if (
      Result.isSuccess(first) &&
      first.value.resolving &&
      !first.value.failure
    ) {
      const { incomplete, options } = first.value;
      return Result.succeed({ incomplete, options, resolving: true });
    }
  }
  return settledDatabaseList(held, cached, allowStale);
}

function readNotionDatabaseSearch(
  token: string,
  query: string,
  settle: boolean | undefined
): Promise<NotionResult<NotionDatabaseList>> {
  if (settle && isHeldFor(heldSearch, token, query)) {
    return answerHeldDiscovery(heldSearch, settle, undefined, undefined);
  }
  if (settle && heldSearch && !heldSearch.settled) {
    return Promise.resolve(Result.fail({ kind: "superseded" }));
  }
  const held =
    settle && heldSearch
      ? holdDiscovery(token, query)
      : joinOrStartSearch(token, query);
  return answerHeldDiscovery(held, settle, undefined, undefined);
}

export async function readNotionDatabaseList(
  token: string,
  {
    allowStale,
    preview,
    query,
    refresh,
    settle,
  }: RequestFor<"notionListDatabases">
): Promise<NotionResult<NotionDatabaseList>> {
  if (query !== undefined) {
    return readNotionDatabaseSearch(token, query, settle);
  }
  const { candidates, preview: partial } = await readNotionCache(token);
  const cached = preview ? (partial ?? candidates) : candidates;
  const fresh =
    cached &&
    !refresh &&
    (preview || !partial) &&
    isFetchedWithin(cached.fetchedAt, NOTION_NAME_TTL_MS);
  const held = preview ? heldPreview : heldDiscovery;
  if (settle && isHeldFor(held, token)) {
    return settledDatabaseList(held, cached, allowStale);
  }
  if (fresh && cached) {
    return Result.succeed({
      ...(cached.hasMore && { hasMore: true }),
      incomplete: false,
      options: cached.options,
    });
  }
  if (isHeldFor(held, token) && !held.settled) {
    return answerHeldDiscovery(held, settle, cached, allowStale);
  }
  const canResume =
    !(preview || refresh) &&
    partial?.previewId &&
    isFetchedWithin(partial.fetchedAt, NOTION_NAME_TTL_MS) &&
    isHeldFor(heldPreview, token) &&
    heldPreview.previewId === partial.previewId;
  const resumed = canResume ? heldPreview?.discovery.expand?.() : undefined;
  if (resumed) {
    heldPreview = undefined;
  }
  const next = holdDiscovery(token, undefined, preview, resumed);
  if (preview) {
    heldPreview = next;
  } else {
    heldDiscovery = next;
  }
  return answerHeldDiscovery(next, settle, cached, allowStale);
}

async function recordLiveDestinations(
  token: string,
  pending: readonly NotionDatabaseDestination[],
  { options, unlabeledDatabases, unreachableDatabases }: NotionNamedDestinations
): Promise<string[]> {
  const resolved = new Set(options.map(notionDestinationId));
  const missing = pending.filter(
    (destination) => !resolved.has(notionDestinationId(destination))
  );
  const unresolved = missing
    .filter(({ databaseId }) => unreachableDatabases.has(databaseId))
    .map(notionDestinationId);
  const lost = new Set(
    missing.map(notionDestinationId).filter((id) => !unresolved.includes(id))
  );
  const fetchedAt = Date.now();
  const settled = options
    .filter(({ databaseId }) => !unlabeledDatabases.has(databaseId))
    .map(
      (option) => [notionDestinationId(option), { fetchedAt, option }] as const
    );
  await updateNotionCache(token, (cache) => {
    const kept = withoutCachedDestinations(cache, lost);
    return {
      ...kept,
      destinations: { ...kept.destinations, ...Object.fromEntries(settled) },
    };
  });
  return unresolved;
}

function priorityOf(background: boolean | undefined): NotionRequestPriority {
  return background ? "background" : "foreground";
}

export async function readNotionDestinations(
  token: string,
  {
    allowStale,
    background,
    destinations,
    refresh,
  }: RequestFor<"notionResolveDestinations">
): Promise<NotionResult<NotionResolvedDestination[]>> {
  const requested = new Map(
    destinations.map((destination) => [
      notionDestinationId(destination),
      destination,
    ])
  );
  const { destinations: known } = await readNotionCache(token);
  const named = new Map<string, NotionDatabaseOption>();
  const pending: NotionDatabaseDestination[] = [];
  for (const [id, destination] of requested) {
    const entry = known[id];
    if (
      entry &&
      !refresh &&
      isFetchedWithin(entry.fetchedAt, NOTION_NAME_TTL_MS)
    ) {
      named.set(id, entry.option);
    } else {
      pending.push(destination);
    }
  }
  if (pending.length > 0) {
    const live = await resolveNotionDestinations(
      token,
      pending,
      priorityOf(background)
    );
    for (const option of live.options) {
      named.set(notionDestinationId(option), option);
    }
    const unresolved = await recordLiveDestinations(token, pending, live);
    const previous = unresolved.map((id) => known[id]);
    if (live.failure && unresolved.length > 0) {
      if (
        !(allowStale && isUnreachable(live.failure)) ||
        previous.some((entry) => !entry)
      ) {
        return Result.fail(live.failure);
      }
      for (const { fetchedAt, option } of previous) {
        named.set(notionDestinationId(option), {
          ...option,
          fetchedAt: isoTime(fetchedAt),
        });
      }
    }
  }
  const options = omitAmbiguousDestinations(
    [...requested.keys()].flatMap((id) => named.get(id) ?? [])
  );
  return Result.succeed(
    await Promise.all(
      options.map(async (option) => ({
        ...option,
        connectionId: await notionConnectionId(token, option),
      }))
    )
  );
}

export async function readNotionDatabaseSchema(
  token: string,
  {
    allowStale,
    databaseId,
    dataSourceId,
    background,
    includeDatabaseUrl,
    refresh,
  }: RequestFor<"notionGetDatabaseSchema">
): Promise<NotionResult<NotionDatabaseSchema>> {
  const destination = { databaseId, dataSourceId };
  const { schemas, searchSchemas } = await readNotionCache(token);
  const id = notionDestinationId(destination);
  const known = schemas[id];
  const discovered = searchSchemas?.properties[id];
  if (
    !(refresh || includeDatabaseUrl) &&
    searchSchemas &&
    discovered &&
    (!known || searchSchemas.fetchedAt > known.fetchedAt)
  ) {
    await rememberNotionSchema(
      token,
      destination,
      discovered,
      undefined,
      searchSchemas.fetchedAt
    );
    return Result.succeed({ ...destination, properties: discovered });
  }
  const cached =
    known && (known.databaseUrl || !includeDatabaseUrl) ? known : undefined;
  const cachedSchema = cached && {
    ...destination,
    ...(cached.databaseUrl && { databaseUrl: cached.databaseUrl }),
    properties: cached.properties,
  };
  if (
    cachedSchema &&
    !refresh &&
    isFetchedWithin(cached.fetchedAt, NOTION_SCHEMA_TTL_MS)
  ) {
    return Result.succeed(cachedSchema);
  }
  const live = await getNotionDatabaseSchema(
    token,
    destination,
    includeDatabaseUrl,
    priorityOf(background)
  );
  if (Result.isSuccess(live)) {
    const { databaseUrl, properties } = live.value;
    await rememberNotionSchema(token, destination, properties, databaseUrl);
    return live;
  }
  await forgetLostNotionDestination(token, destination, live.error);
  return allowStale && cachedSchema && isUnreachable(live.error)
    ? Result.succeed({
        ...cachedSchema,
        stale: { error: live.error, fetchedAt: isoTime(cached.fetchedAt) },
      })
    : live;
}
