import { Result } from "@praha/byethrow";
import { safeParse } from "valibot";
import {
  NOTION_EXISTING_PAGE_LIMIT,
  NotionApiPageQuerySchema,
  type NotionExistingPage,
  type NotionExistingPages,
} from "@/schemas/notion";
import {
  classifyHttpError,
  type NotionResult,
  requestNotion,
} from "./notion_http";

const QUERY_PAGE_SIZE = 100;
const PAGE_LOOKUP_QUERY_LIMIT = 5;

type UrlMatches = {
  hasMore: boolean;
  matches: NotionExistingPage[];
  nextCursor: string | undefined;
};

async function queryUrlMatches(
  token: string,
  dataSourceId: string,
  urlPropertyId: string,
  url: string,
  cursor?: string
): Promise<NotionResult<UrlMatches>> {
  const result = await requestNotion(
    token,
    `/v1/data_sources/${dataSourceId}/query`,
    JSON.stringify({
      filter: { property: urlPropertyId, url: { equals: url } },
      page_size: QUERY_PAGE_SIZE,
      result_type: "page",
      sorts: [{ direction: "descending", timestamp: "last_edited_time" }],
      ...(cursor && { start_cursor: cursor }),
    })
  );
  if (Result.isFailure(result)) {
    return result;
  }
  if (!result.value.response.ok) {
    return Result.fail(classifyHttpError(result.value, token, [url]));
  }
  const parsed = safeParse(NotionApiPageQuerySchema, result.value.json);
  if (!parsed.success) {
    return Result.fail({ kind: "invalid-response" });
  }
  const { has_more: hasMore, next_cursor: nextCursor, results } = parsed.output;
  const matches: NotionExistingPage[] = [];
  for (const page of results) {
    const properties = Object.values(page.properties);
    const source = properties.find(({ id }) => id === urlPropertyId);
    if (source?.type !== "url") {
      return Result.fail({ kind: "invalid-response" });
    }
    if (source.url === url && !page.in_trash) {
      const title = properties.find(({ type }) => type === "title")?.title;
      matches.push({
        pageId: page.id,
        title: (title ?? []).map(({ plain_text }) => plain_text).join(""),
        url: page.url,
      });
    }
  }
  return Result.succeed({
    hasMore,
    matches,
    nextCursor: nextCursor ?? undefined,
  });
}

export async function findNotionPagesByUrl(
  token: string,
  dataSourceId: string,
  urlPropertyId: string,
  url: string
): Promise<NotionResult<NotionExistingPages | undefined>> {
  const found = await queryUrlMatches(token, dataSourceId, urlPropertyId, url);
  if (Result.isFailure(found)) {
    return found;
  }
  const { hasMore, matches } = found.value;
  if (matches.length === 0) {
    return hasMore
      ? Result.fail({ kind: "invalid-response" })
      : Result.succeed(undefined);
  }
  return Result.succeed({
    existing: matches.slice(0, NOTION_EXISTING_PAGE_LIMIT),
    more: hasMore || matches.length > NOTION_EXISTING_PAGE_LIMIT,
  });
}

async function searchNotionPageByUrl(
  token: string,
  dataSourceId: string,
  urlPropertyId: string,
  url: string,
  pageId: string,
  cursor: string | undefined,
  queriesLeft: number
): Promise<NotionResult<NotionExistingPage | undefined>> {
  if (queriesLeft === 0) {
    return Result.fail({ kind: "invalid-response" });
  }
  const found = await queryUrlMatches(
    token,
    dataSourceId,
    urlPropertyId,
    url,
    cursor
  );
  if (Result.isFailure(found)) {
    return found;
  }
  const { hasMore, matches, nextCursor } = found.value;
  const page = matches.find((match) => match.pageId === pageId);
  if (page || !hasMore) {
    return Result.succeed(page);
  }
  if (!nextCursor) {
    return Result.fail({ kind: "invalid-response" });
  }
  return searchNotionPageByUrl(
    token,
    dataSourceId,
    urlPropertyId,
    url,
    pageId,
    nextCursor,
    queriesLeft - 1
  );
}

export function findNotionPageByUrl(
  token: string,
  dataSourceId: string,
  urlPropertyId: string,
  url: string,
  pageId: string
): Promise<NotionResult<NotionExistingPage | undefined>> {
  return searchNotionPageByUrl(
    token,
    dataSourceId,
    urlPropertyId,
    url,
    pageId,
    undefined,
    PAGE_LOOKUP_QUERY_LIMIT
  );
}
