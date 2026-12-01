import { Result } from "@praha/byethrow";
import {
  NOTION_CLIP_LAUNCH_KEY,
  NOTION_CLIP_LAUNCH_MAX_AGE_MS,
  safeParseNotionClipLaunch,
} from "@/schemas/notion_clip_launch";
import { toErrorMessage } from "@/utils/errors";

export async function takeNotionClipLaunch(): Promise<
  Result.Result<number | null, string>
> {
  return await Result.try({
    catch: (error) => toErrorMessage(error, "notion clip launch"),
    try: async () => {
      const stored = await chrome.storage.session.get(NOTION_CLIP_LAUNCH_KEY);
      if (!Object.hasOwn(stored, NOTION_CLIP_LAUNCH_KEY)) {
        return null;
      }
      await chrome.storage.session.remove(NOTION_CLIP_LAUNCH_KEY);
      const launch = safeParseNotionClipLaunch(stored[NOTION_CLIP_LAUNCH_KEY]);
      if (
        !launch ||
        Date.now() - launch.requestedAt > NOTION_CLIP_LAUNCH_MAX_AGE_MS
      ) {
        return null;
      }
      const [tab] = await chrome.tabs.query({
        active: true,
        currentWindow: true,
      });
      return tab?.id === launch.tabId && tab.url === launch.url
        ? launch.tabId
        : null;
    },
  });
}
