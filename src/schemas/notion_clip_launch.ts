import {
  type InferOutput,
  number,
  object,
  optional,
  safeParse,
  string,
} from "valibot";

export const NOTION_CLIP_COMMAND = "notion-clip";
export const NOTION_CLIP_LAUNCH_KEY = "notionClipLaunch";
export const NOTION_CLIP_LAUNCH_MAX_AGE_MS = 2 * 60 * 1000;

const NotionClipLaunchSchema = object({
  requestedAt: number(),
  tabId: number(),
  url: optional(string()),
});

export type NotionClipLaunch = InferOutput<typeof NotionClipLaunchSchema>;

export function safeParseNotionClipLaunch(
  value: unknown
): NotionClipLaunch | null {
  const result = safeParse(NotionClipLaunchSchema, value);
  return result.success ? result.output : null;
}
