import {
  array,
  type InferOutput,
  integer,
  literal,
  number,
  object,
  optional,
  pipe,
  record,
  regex,
  safeParse,
  string,
} from "valibot";
import {
  NotionDatabaseOptionSchema,
  NotionDatabaseUrlSchema,
  NotionPropertySchema,
} from "./notion";

export const NOTION_CACHE_KEY = "notionDestinationCache";
export const NOTION_NAME_TTL_MS = 60 * 60 * 1000;
export const NOTION_SCHEMA_TTL_MS = 5 * 60 * 1000;
export const NOTION_CACHE_USABLE_MS = 24 * 60 * 60 * 1000;

const CONNECTION_DIGEST = /^[a-f0-9]{64}$/u;
const FetchedAtSchema = pipe(number(), integer());

const CandidateListSchema = object({
  fetchedAt: FetchedAtSchema,
  hasMore: optional(literal(true)),
  options: array(NotionDatabaseOptionSchema),
  previewId: optional(string()),
});

const NotionCacheSchema = object({
  candidates: optional(CandidateListSchema),
  connection: pipe(string(), regex(CONNECTION_DIGEST)),
  destinations: record(
    string(),
    object({ fetchedAt: FetchedAtSchema, option: NotionDatabaseOptionSchema })
  ),
  preview: optional(CandidateListSchema),
  schemas: record(
    string(),
    object({
      databaseUrl: optional(NotionDatabaseUrlSchema),
      fetchedAt: FetchedAtSchema,
      properties: array(NotionPropertySchema),
    })
  ),
  searchSchemas: optional(
    object({
      fetchedAt: FetchedAtSchema,
      properties: record(string(), array(NotionPropertySchema)),
    })
  ),
});
export type NotionCache = InferOutput<typeof NotionCacheSchema>;

export function safeParseNotionCache(value: unknown): NotionCache | null {
  const result = safeParse(NotionCacheSchema, value);
  return result.success ? result.output : null;
}
