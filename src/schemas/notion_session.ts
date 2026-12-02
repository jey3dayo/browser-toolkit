import {
  type InferOutput,
  integer,
  number,
  object,
  optional,
  picklist,
  pipe,
  regex,
  safeParse,
  string,
} from "valibot";
import { ERROR_CODE } from "./notion-shared";

export const NOTION_RATE_PAUSE_KEY_PREFIX = "notionRatePause:";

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
