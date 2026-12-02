import {
  storageLocalGetTyped,
  storageLocalRemove,
  storageLocalSet,
} from "@/background/storage";
import type {
  NotionDatabaseDestination,
  NotionDatabaseSchema,
  NotionError,
  NotionProperty,
} from "@/schemas/notion";
import {
  NOTION_CACHE_KEY,
  NOTION_CACHE_USABLE_MS,
  NOTION_SCHEMA_TTL_MS,
  type NotionCache,
  safeParseNotionCache,
} from "@/schemas/notion_cache";
import { toErrorMessage } from "@/utils/errors";
import { debugLogSilently } from "@/utils/ignore_rejection";
import { notionDestinationId } from "@/utils/notion_destination";
import { notionDigest } from "./notion_digest";

function cacheConnection(token: string): Promise<string> {
  return notionDigest(["notion-cache", token]);
}

function warnStorageFailure(message: string, error: unknown): void {
  debugLogSilently(
    "notion",
    message,
    { message: toErrorMessage(error, "storage") },
    "warn"
  );
}

export function isFetchedWithin(fetchedAt: number, limitMs: number): boolean {
  const age = Date.now() - fetchedAt;
  return age >= 0 && age < limitMs;
}

function isUsable({ fetchedAt }: { fetchedAt: number }): boolean {
  return isFetchedWithin(fetchedAt, NOTION_CACHE_USABLE_MS);
}

function usableEntries<T extends { fetchedAt: number }>(
  entries: Record<string, T>
): Record<string, T> {
  return Object.fromEntries(
    Object.entries(entries).filter(([, entry]) => isUsable(entry))
  );
}

function cacheForConnection(stored: unknown, connection: string): NotionCache {
  const cache = safeParseNotionCache(stored);
  if (cache?.connection !== connection) {
    return { connection, destinations: {}, schemas: {} };
  }
  const { candidates, destinations, schemas, searchSchemas } = cache;
  return {
    ...(candidates && isUsable(candidates) && { candidates }),
    ...(cache.preview && isUsable(cache.preview) && { preview: cache.preview }),
    connection,
    ...(searchSchemas &&
      isFetchedWithin(searchSchemas.fetchedAt, NOTION_SCHEMA_TTL_MS) && {
        searchSchemas,
      }),
    destinations: usableEntries(destinations),
    schemas: usableEntries(schemas),
  };
}

export async function readNotionCache(token: string): Promise<NotionCache> {
  const connection = await cacheConnection(token);
  try {
    const stored = await storageLocalGetTyped([NOTION_CACHE_KEY]);
    return cacheForConnection(stored[NOTION_CACHE_KEY], connection);
  } catch (error) {
    warnStorageFailure("destination cache was not read", error);
    return cacheForConnection(undefined, connection);
  }
}

let cacheWrites: Promise<unknown> = Promise.resolve();

function queueCacheWrite(write: () => Promise<void>): Promise<void> {
  const queued = cacheWrites.then(write, write);
  cacheWrites = queued;
  return queued;
}

function isStillConnected(storedToken: unknown, token: string): boolean {
  return typeof storedToken === "string" && storedToken.trim() === token;
}

export function updateNotionCache(
  token: string,
  change: (cache: NotionCache) => NotionCache
): Promise<void> {
  return queueCacheWrite(async () => {
    try {
      const connection = await cacheConnection(token);
      const stored = await storageLocalGetTyped([
        "notionApiToken",
        NOTION_CACHE_KEY,
      ]);
      if (!isStillConnected(stored.notionApiToken, token)) {
        return;
      }
      await storageLocalSet({
        [NOTION_CACHE_KEY]: change(
          cacheForConnection(stored[NOTION_CACHE_KEY], connection)
        ),
      });
    } catch (error) {
      warnStorageFailure("destination cache was not recorded", error);
    }
  });
}

export function withoutCachedDestinations(
  cache: NotionCache,
  ids: ReadonlySet<string>
): NotionCache {
  const { candidates, destinations, schemas, searchSchemas } = cache;
  const keep = <T>(entries: Record<string, T>): Record<string, T> =>
    Object.fromEntries(Object.entries(entries).filter(([id]) => !ids.has(id)));
  return {
    ...cache,
    ...(candidates && {
      candidates: {
        ...candidates,
        options: candidates.options.filter(
          (option) => !ids.has(notionDestinationId(option))
        ),
      },
    }),
    ...(ids.size > 0 && { preview: undefined }),
    ...(searchSchemas && {
      searchSchemas: {
        ...searchSchemas,
        properties: keep(searchSchemas.properties),
      },
    }),
    destinations: keep(destinations),
    schemas: keep(schemas),
  };
}

const LOST_DESTINATION_KINDS: readonly NotionError["kind"][] = [
  "forbidden",
  "not-found",
  "unavailable-destination",
];

export async function forgetLostNotionDestination(
  token: string,
  destination: NotionDatabaseDestination,
  error: NotionError
): Promise<void> {
  if (LOST_DESTINATION_KINDS.includes(error.kind)) {
    const lost = new Set([notionDestinationId(destination)]);
    await updateNotionCache(token, (cache) =>
      withoutCachedDestinations(cache, lost)
    );
  }
}

export function forgetNotionConnection(token: string): Promise<void> {
  return updateNotionCache(token, ({ connection }) => ({
    connection,
    destinations: {},
    schemas: {},
  }));
}

export function rememberSearchSchemas(
  token: string,
  schemas: NotionDatabaseSchema[],
  fetchedAt: number
): Promise<void> {
  const properties = Object.fromEntries(
    schemas.map((schema) => [notionDestinationId(schema), schema.properties])
  );
  return updateNotionCache(token, (cache) =>
    cache.searchSchemas && cache.searchSchemas.fetchedAt > fetchedAt
      ? cache
      : { ...cache, searchSchemas: { fetchedAt, properties } }
  );
}

export function rememberNotionSchema(
  token: string,
  destination: NotionDatabaseDestination,
  properties: NotionProperty[],
  databaseUrl?: string,
  searchFetchedAt?: number
): Promise<void> {
  const id = notionDestinationId(destination);
  const fetchedAt = searchFetchedAt ?? Date.now();
  return updateNotionCache(token, (cache) => {
    if (
      searchFetchedAt !== undefined &&
      (cache.searchSchemas?.fetchedAt !== searchFetchedAt ||
        !cache.searchSchemas.properties[id] ||
        (cache.schemas[id]?.fetchedAt ?? -1) >= searchFetchedAt)
    ) {
      return cache;
    }
    const knownUrl = databaseUrl ?? cache.schemas[id]?.databaseUrl;
    return {
      ...cache,
      schemas: {
        ...cache.schemas,
        [id]: {
          ...(knownUrl && { databaseUrl: knownUrl }),
          fetchedAt,
          properties,
        },
      },
    };
  });
}

export function discardNotionCacheOnConnectionChange(): void {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && "notionApiToken" in changes) {
      queueCacheWrite(async () => {
        try {
          await storageLocalRemove(NOTION_CACHE_KEY);
        } catch (error) {
          warnStorageFailure("destination cache was not discarded", error);
        }
      });
    }
  });
}
