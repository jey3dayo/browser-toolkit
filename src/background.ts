import { APP_NAME } from "@/app_meta";
import {
  handleChatGptTabRemoved,
  handleChatGptTabUpdated,
} from "@/background/chatgpt_session";
import {
  registerContextMenuHandlers,
  scheduleContextMenuRecovery,
  scheduleRefreshContextMenus,
} from "@/background/context_menu_registry";
import { syncFocusOverrideContentScript } from "@/background/focus_override_registration";
import { discardNotionCacheOnConnectionChange } from "@/background/notion_cache";
import { registerNotionClipCommand } from "@/background/notion_clip_launch";
import { initializeDiscoveryDebugMode } from "@/background/notion_destination_diagnostics";
import { registerRuntimeMessageHandlers } from "@/background/runtime";
import { runMigrations } from "@/storage/migrations";
import { addSyncSettingsListener } from "@/storage/sync_fallback";
import { debugLog } from "@/utils/debug_log";
import { debugLogSilently, ignoreRejection } from "@/utils/ignore_rejection";

if (process.env.NODE_ENV === "development") {
  import("@/background/dev-reload");
}

chrome.runtime.onInstalled.addListener((details) => {
  console.log(`${APP_NAME} installed (reason: ${details.reason})`);
  ignoreRejection(
    debugLog("background", "extension installed", {
      reason: details.reason,
    }),
    "background: extension installed"
  );

  if (details.reason === "install" || details.reason === "update") {
    runMigrations()
      .then(() => {
        console.log("Storage migrations completed");
      })
      .catch((error) => {
        console.error("Failed to run storage migrations:", error);
      });
  }

  scheduleRefreshContextMenus();
  ignoreRejection(
    syncFocusOverrideContentScript(),
    "background: sync focus override on install"
  );
});

chrome.runtime.onStartup.addListener(() => {
  ignoreRejection(
    debugLog("background", "extension startup"),
    "background: extension startup"
  );
  scheduleContextMenuRecovery();
  ignoreRejection(
    syncFocusOverrideContentScript(),
    "background: sync focus override on startup"
  );
});

const MENU_CONFIG_KEYS = [
  "contextActions",
  "searchEngines",
  "searchEngineGroups",
  "textTemplates",
];

addSyncSettingsListener(
  [...MENU_CONFIG_KEYS, "focusOverridePatterns"],
  (changes) => {
    if (MENU_CONFIG_KEYS.some((key) => key in changes)) {
      ignoreRejection(
        debugLog("background", "storage changed, refreshing menus", {
          keys: Object.keys(changes),
        }),
        "background: storage changed, refreshing menus"
      );
      scheduleRefreshContextMenus();
    }

    if ("focusOverridePatterns" in changes) {
      ignoreRejection(
        syncFocusOverrideContentScript(),
        "background: sync focus override on storage change"
      );
    }
  }
);

registerContextMenuHandlers();
registerNotionClipCommand();
registerRuntimeMessageHandlers();
initializeDiscoveryDebugMode();
discardNotionCacheOnConnectionChange();

function logChatGptTabFailure(message: string, error: unknown): void {
  ignoreRejection(
    debugLog(
      "background",
      message,
      { error: error instanceof Error ? error.message : "unknown" },
      "error"
    ),
    "background: ChatGPT tab failure"
  );
}

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  handleChatGptTabUpdated(tabId, changeInfo.url ?? tab.url).catch(
    (error: unknown) =>
      logChatGptTabFailure("ChatGPT tab update handling failed", error)
  );
});

chrome.tabs.onRemoved.addListener((tabId) => {
  handleChatGptTabRemoved(tabId).catch((error: unknown) =>
    logChatGptTabFailure("ChatGPT tab removal handling failed", error)
  );
});

scheduleContextMenuRecovery();

syncFocusOverrideContentScript().catch(() => {
  // no-op
});

if (chrome.alarms) {
  const alarmName = "keep-alive";
  let alarmSync = Promise.resolve();

  const syncKeepAliveAlarm = () => {
    alarmSync = alarmSync
      .then(async () => {
        const { debugMode } = await chrome.storage.local.get("debugMode");
        if (debugMode !== true) {
          await chrome.alarms.clear(alarmName);
          return;
        }

        if (!(await chrome.alarms.get(alarmName))) {
          await chrome.alarms.create(alarmName, { periodInMinutes: 1 });
        }
      })
      .catch((error: unknown) => {
        console.error("Failed to sync the heartbeat alarm:", error);
      });
  };

  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === alarmName) {
      debugLogSilently("background", "Service Worker keep-alive ping");
    }
  });

  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName === "local" && "debugMode" in changes) {
      syncKeepAliveAlarm();
    }
  });

  syncKeepAliveAlarm();
}
