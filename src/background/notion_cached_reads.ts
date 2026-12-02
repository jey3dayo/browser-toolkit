import { Result } from "@praha/byethrow";
import {
  getNotionDatabaseSchema,
  listNotionDatabases,
  resolveNotionDestinations,
} from "@/background/notion";
import {
  forgetLostNotionDestination,
  forgetNotionConnection,
  isFetchedWithin,
  readNotionCache,
  rememberNotionSchema,
  updateNotionCache,
  withoutCachedDestinations,
} from "@/background/notion_cache";
import {
  type NotionNamedDestinations,
  omitAmbiguousDestinations,
} from "@/background/notion_destinations";
import { notionDigest } from "@/background/notion_digest";
import type { NotionResult } from "@/background/notion_http";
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

export async function readNotionDatabaseList(
  token: string,
  { allowStale, refresh }: RequestFor<"notionListDatabases">
): Promise<NotionResult<NotionDatabaseList>> {
  const { candidates } = await readNotionCache(token);
  if (
    candidates &&
    !refresh &&
    isFetchedWithin(candidates.fetchedAt, NOTION_NAME_TTL_MS)
  ) {
    return Result.succeed({ incomplete: false, options: candidates.options });
  }
  const live = await listNotionDatabases(token);
  const failure = Result.isFailure(live) ? live.error : live.value.failure;
  if (allowStale && candidates && failure && isUnreachable(failure)) {
    const fetchedAt = isoTime(candidates.fetchedAt);
    return Result.succeed({
      incomplete: false,
      options: candidates.options.map((option) => ({ ...option, fetchedAt })),
      stale: { error: failure, fetchedAt },
    });
  }
  if (Result.isFailure(live)) {
    return live;
  }
  if (failure?.kind === "unauthorized") {
    await forgetNotionConnection(token);
  }
  const { incomplete, options } = live.value;
  if (!incomplete) {
    const fetchedAt = Date.now();
    await updateNotionCache(token, (cache) => ({
      ...cache,
      candidates: { fetchedAt, options },
    }));
  }
  return Result.succeed({ incomplete, options });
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

export async function readNotionDestinations(
  token: string,
  { allowStale, destinations, refresh }: RequestFor<"notionResolveDestinations">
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
    const live = await resolveNotionDestinations(token, pending);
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
    includeDatabaseUrl,
    refresh,
  }: RequestFor<"notionGetDatabaseSchema">
): Promise<NotionResult<NotionDatabaseSchema>> {
  const destination = { databaseId, dataSourceId };
  const known = (await readNotionCache(token)).schemas[
    notionDestinationId(destination)
  ];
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
    includeDatabaseUrl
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
