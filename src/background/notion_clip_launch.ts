import { t } from "@/i18n";
import {
  NOTION_CLIP_COMMAND,
  NOTION_CLIP_LAUNCH_KEY,
  type NotionClipLaunch,
} from "@/schemas/notion_clip_launch";
import { debugLog } from "@/utils/debug_log";
import { formatErrorLog } from "@/utils/errors";
import { ignoreRejection } from "@/utils/ignore_rejection";
import { showNotification } from "@/utils/notifications";

type LaunchTab = Pick<chrome.tabs.Tab, "id" | "url" | "windowId">;

async function resolveLaunchTab(
  source: LaunchTab | undefined
): Promise<LaunchTab | undefined> {
  if (source?.id !== undefined) {
    return source;
  }
  const [active] = await chrome.tabs.query({
    active: true,
    lastFocusedWindow: true,
  });
  return active;
}

export async function launchNotionClip(source?: LaunchTab): Promise<void> {
  const tab = await resolveLaunchTab(source);
  if (tab?.id === undefined) {
    return;
  }
  const launch: NotionClipLaunch = {
    requestedAt: Date.now(),
    tabId: tab.id,
    url: tab.url,
  };
  await chrome.storage.session.set({ [NOTION_CLIP_LAUNCH_KEY]: launch });
  try {
    await chrome.action.openPopup({ windowId: tab.windowId });
  } catch (error) {
    await debugLog(
      "launchNotionClip",
      "openPopup failed",
      { error: formatErrorLog("", {}, error) },
      "warn"
    );
    await showNotification({
      message: t("background.notionClip.popupNotOpened"),
      title: t("background.notionClip.popupNotOpenedTitle"),
    });
  }
}

export function registerNotionClipCommand(): void {
  chrome.commands.onCommand.addListener((command, tab) => {
    if (command === NOTION_CLIP_COMMAND) {
      ignoreRejection(launchNotionClip(tab), "notion_clip_launch: command");
    }
  });
}
