import {
  type InferOutput,
  integer,
  number,
  object,
  optional,
  picklist,
  pipe,
  record,
  regex,
  safeParse,
  string,
} from "valibot";
import { NotionResolvedDestinationsSchema } from "./notion";
import { ERROR_CODE } from "./notion-shared";

export const NOTION_RATE_PAUSE_KEY_PREFIX = "notionRatePause:";
export const NOTION_DESTINATION_CACHE_KEY = "notionResolvedDestinations";
export const NOTION_DESTINATION_CACHE_TTL_MS = 5 * 60 * 1000;

const TimestampSchema = pipe(number(), integer());

const NotionRatePauseSchema = object({
  reason: optional(pipe(string(), regex(ERROR_CODE))),
  resumeAt: TimestampSchema,
  status: picklist([429, 529]),
});
export type NotionRatePause = InferOutput<typeof NotionRatePauseSchema>;

export function safeParseNotionRatePause(
  value: unknown
): NotionRatePause | null {
  const result = safeParse(NotionRatePauseSchema, value);
  return result.success ? result.output : null;
}

const NotionDestinationCacheSchema = record(
  string(),
  object({
    expiresAt: TimestampSchema,
    options: NotionResolvedDestinationsSchema,
  })
);
export type NotionDestinationCache = InferOutput<
  typeof NotionDestinationCacheSchema
>;

export function safeParseNotionDestinationCache(
  value: unknown
): NotionDestinationCache | null {
  const result = safeParse(NotionDestinationCacheSchema, value);
  return result.success ? result.output : null;
}
