import type {
  NotionDatabaseDestination,
  NotionResolvedDestination,
} from "@/schemas/notion";
import {
  NOTION_DESTINATION_CACHE_KEY,
  NOTION_DESTINATION_CACHE_TTL_MS,
  type NotionDestinationCache,
  safeParseNotionDestinationCache,
} from "@/schemas/notion_session";
import { toErrorMessage } from "@/utils/errors";
import { debugLogSilently } from "@/utils/ignore_rejection";
import { notionDestinationId } from "@/utils/notion_destination";
import { notionDigest } from "./notion_digest";

export function destinationCacheKey(
  token: string,
  destinations: readonly NotionDatabaseDestination[]
): Promise<string> {
  const ids = [...new Set(destinations.map(notionDestinationId))].sort();
  return notionDigest(["notion-destinations", token, ...ids]);
}

async function readFreshEntries(): Promise<NotionDestinationCache> {
  const stored = await chrome.storage.session.get(NOTION_DESTINATION_CACHE_KEY);
  const cache =
    safeParseNotionDestinationCache(stored[NOTION_DESTINATION_CACHE_KEY]) ?? {};
  const now = Date.now();
  return Object.fromEntries(
    Object.entries(cache).filter(([, entry]) => entry.expiresAt > now)
  );
}

export async function readCachedDestinations(
  key: string
): Promise<NotionResolvedDestination[] | undefined> {
  try {
    return (await readFreshEntries())[key]?.options;
  } catch (error) {
    debugLogSilently(
      "notion",
      "destination cache was not read",
      { message: toErrorMessage(error, "storage") },
      "warn"
    );
    return undefined;
  }
}

export async function cacheDestinations(
  key: string,
  options: NotionResolvedDestination[]
): Promise<void> {
  try {
    await chrome.storage.session.set({
      [NOTION_DESTINATION_CACHE_KEY]: {
        ...(await readFreshEntries()),
        [key]: {
          expiresAt: Date.now() + NOTION_DESTINATION_CACHE_TTL_MS,
          options,
        },
      },
    });
  } catch (error) {
    debugLogSilently(
      "notion",
      "destination cache was not recorded",
      { message: toErrorMessage(error, "storage") },
      "warn"
    );
  }
}
