import { APP_NAME } from "@/app_meta";
import {
  buildContextMenuSelectionContext,
  handleCalendarContextMenuClick,
  handleContextMenuClick,
  showContextMenuUnexpectedErrorOverlay,
} from "@/background/context_menu_actions";
import { handleCopyTitleLinkContextMenuClick } from "@/background/context_menu_copy";
import { handleGeminiResearchContextMenuClick } from "@/background/context_menu_gemini";
import {
  handleBatchSearchClick,
  handleSearchEngineClick,
  handleTemplateClick,
} from "@/background/context_menu_handlers";
import {
  CONTEXT_MENU_ACTION_PREFIX,
  CONTEXT_MENU_BATCH_SEARCH_PARENT_ID,
  CONTEXT_MENU_BATCH_SEARCH_PREFIX,
  CONTEXT_MENU_BUILTIN_SEPARATOR_ID,
  CONTEXT_MENU_CALENDAR_ID,
  CONTEXT_MENU_COPY_LINK_PREFIX,
  CONTEXT_MENU_COPY_TITLE_LINK_ID,
  CONTEXT_MENU_CUSTOM_SEPARATOR_ID,
  CONTEXT_MENU_GEMINI_RESEARCH_ID,
  CONTEXT_MENU_NOTION_CLIP_ID,
  CONTEXT_MENU_NOTION_SEPARATOR_ID,
  CONTEXT_MENU_QR_CODE_ID,
  CONTEXT_MENU_ROOT_ID,
  CONTEXT_MENU_SEARCH_PARENT_ID,
  CONTEXT_MENU_SEARCH_PREFIX,
  CONTEXT_MENU_SEARCH_SEPARATOR_ID,
  CONTEXT_MENU_SETTINGS_ID,
  CONTEXT_MENU_TEMPLATE_PREFIX,
  CONTEXT_MENU_TEMPLATE_ROOT_ID,
  CONTEXT_MENU_TEMPLATE_SEPARATOR_ID,
} from "@/background/context_menu_ids";
import { handleQrCodeContextMenuClick } from "@/background/context_menu_qrcode";
import {
  hasValidContextMenuSnapshot,
  reconcileContextMenus,
} from "@/background/context_menu_reconciler";
import {
  ensureContextActionsInitialized,
  ensureSearchEngineGroupsInitialized,
  ensureSearchEnginesInitialized,
  ensureTextTemplatesInitialized,
} from "@/background/context_menu_storage";
import { launchNotionClip } from "@/background/notion_clip_launch";
import type { ContextAction } from "@/context_actions";
import { t } from "@/i18n";
import { getPaneSurfacePage } from "@/popup/panes";
import { resolveGroupSearchEngines } from "@/search_engine_groups";
import { debugLog } from "@/utils/debug_log";
import { formatErrorLog } from "@/utils/errors";
import { debugLogSilently, ignoreRejection } from "@/utils/ignore_rejection";
import {
  CONTEXT_MENU_LINK_FORMATS,
  coerceLinkFormat,
  LINK_FORMAT_OPTIONS,
} from "@/utils/link_format";

let contextMenuRefreshQueue: Promise<void> = Promise.resolve();
const LINK_FORMAT_LABELS = new Map(
  LINK_FORMAT_OPTIONS.map((option) => [option.value, option.label])
);
type ContextMenuContexts = chrome.contextMenus.CreateProperties["contexts"];

const ROOT_MENU_CONTEXTS: ContextMenuContexts = [
  "page",
  "selection",
  "editable",
  "link",
];

const SUMMARIZE_ACTION_ID = "builtin:summarize";

function createQrCodeMenuItem(): chrome.contextMenus.CreateProperties {
  return {
    contexts: ROOT_MENU_CONTEXTS,
    id: CONTEXT_MENU_QR_CODE_ID,
    parentId: CONTEXT_MENU_ROOT_ID,
    title: t("contextMenu.qrCode"),
  };
}

function createBuiltinSeparatorItem(): chrome.contextMenus.CreateProperties {
  return {
    contexts: ROOT_MENU_CONTEXTS,
    id: CONTEXT_MENU_BUILTIN_SEPARATOR_ID,
    parentId: CONTEXT_MENU_ROOT_ID,
    type: "separator",
  };
}

function createCalendarMenuItem(): chrome.contextMenus.CreateProperties {
  return {
    contexts: ROOT_MENU_CONTEXTS,
    id: CONTEXT_MENU_CALENDAR_ID,
    parentId: CONTEXT_MENU_ROOT_ID,
    title: t("contextMenu.calendar"),
  };
}

function createGeminiMenuItem(): chrome.contextMenus.CreateProperties {
  return {
    contexts: ["page", "selection", "link"],
    id: CONTEXT_MENU_GEMINI_RESEARCH_ID,
    parentId: CONTEXT_MENU_ROOT_ID,
    title: t("contextMenu.geminiResearch"),
  };
}

function createAiGroupMenuItems(
  actions: readonly ContextAction[]
): chrome.contextMenus.CreateProperties[] {
  const items: chrome.contextMenus.CreateProperties[] = [];
  const hasSummarize = actions.some(
    (action) => action.id === SUMMARIZE_ACTION_ID
  );
  if (!hasSummarize) {
    items.push(createGeminiMenuItem());
  }
  for (const action of actions) {
    items.push({
      contexts: ROOT_MENU_CONTEXTS,
      id: `${CONTEXT_MENU_ACTION_PREFIX}${action.id}`,
      parentId: CONTEXT_MENU_ROOT_ID,
      title: action.title,
    });
    if (action.id === SUMMARIZE_ACTION_ID) {
      items.push(createGeminiMenuItem());
    }
  }
  return items;
}

function handleExactMenuItemClick(
  menuItemId: string,
  tabId: number,
  tab: chrome.tabs.Tab | undefined,
  info: chrome.contextMenus.OnClickData
): boolean {
  if (menuItemId === CONTEXT_MENU_NOTION_CLIP_ID) {
    ignoreRejection(
      launchNotionClip(tab),
      "context_menu_registry: Notion clip click"
    );
    return true;
  }
  if (menuItemId === CONTEXT_MENU_QR_CODE_ID) {
    ignoreRejection(
      handleQrCodeContextMenuClick({
        pageUrl: info.pageUrl,
        tab,
        tabId,
      }),
      "context_menu_registry: QR code click"
    );
    return true;
  }
  if (menuItemId === CONTEXT_MENU_CALENDAR_ID) {
    ignoreRejection(
      handleCalendarContextMenuClick({ info, tab, tabId }),
      "context_menu_registry: calendar click"
    );
    return true;
  }
  if (menuItemId === CONTEXT_MENU_GEMINI_RESEARCH_ID) {
    ignoreRejection(
      handleGeminiResearchContextMenuClick({ info, tab, tabId }),
      "context_menu_registry: Gemini research click"
    );
    return true;
  }
  if (menuItemId === CONTEXT_MENU_SETTINGS_ID) {
    ignoreRejection(
      chrome.tabs.create({
        url: chrome.runtime.getURL(
          `${getPaneSurfacePage("pane-settings")}#pane-settings`
        ),
      }),
      "context_menu_registry: open settings"
    );
    return true;
  }
  return false;
}

export function registerContextMenuHandlers(): void {
  chrome.contextMenus.onClicked.addListener(
    (info: chrome.contextMenus.OnClickData, tab?: chrome.tabs.Tab) => {
      if (typeof info.menuItemId !== "string") {
        return;
      }

      const tabId = tab?.id;
      if (tabId === undefined) {
        return;
      }

      const { menuItemId } = info;

      if (menuItemId.startsWith(CONTEXT_MENU_COPY_LINK_PREFIX)) {
        const formatId = menuItemId.slice(CONTEXT_MENU_COPY_LINK_PREFIX.length);
        const format = coerceLinkFormat(formatId) ?? undefined;
        handleCopyTitleLinkContextMenuClick({ tab, tabId }, format).catch(
          () => {}
        );
        return;
      }

      if (handleExactMenuItemClick(menuItemId, tabId, tab, info)) {
        return;
      }

      if (menuItemId.startsWith(CONTEXT_MENU_SEARCH_PREFIX)) {
        const engineId = menuItemId.slice(CONTEXT_MENU_SEARCH_PREFIX.length);
        ignoreRejection(
          handleSearchEngineClick(engineId, info, tab),
          "context_menu_registry: search engine click"
        );
        return;
      }

      if (menuItemId.startsWith(CONTEXT_MENU_BATCH_SEARCH_PREFIX)) {
        const groupId = menuItemId.slice(
          CONTEXT_MENU_BATCH_SEARCH_PREFIX.length
        );
        ignoreRejection(
          handleBatchSearchClick(groupId, info, tab),
          "context_menu_registry: batch search click"
        );
        return;
      }

      if (menuItemId.startsWith(CONTEXT_MENU_TEMPLATE_PREFIX)) {
        const templateId = menuItemId.slice(
          CONTEXT_MENU_TEMPLATE_PREFIX.length
        );
        ignoreRejection(
          handleTemplateClick(tabId, templateId),
          "context_menu_registry: template click"
        );
        return;
      }

      if (!menuItemId.startsWith(CONTEXT_MENU_ACTION_PREFIX)) {
        return;
      }

      const selectionContext = buildContextMenuSelectionContext(info);
      const actionId = menuItemId.slice(CONTEXT_MENU_ACTION_PREFIX.length);
      (async () => {
        try {
          const actions = await ensureContextActionsInitialized();
          await handleContextMenuClick({ actionId, info, tab, tabId }, actions);
        } catch (error) {
          try {
            await showContextMenuUnexpectedErrorOverlay(
              tabId,
              selectionContext.initialSource,
              error
            );
          } catch {}
        }
      })();
    }
  );
}

async function updateContextMenus(
  mode: "refresh" | "recover"
): Promise<boolean> {
  try {
    if (mode === "recover" && (await hasValidContextMenuSnapshot())) {
      return true;
    }

    const [searchEngines, templates, actions] = await Promise.all([
      ensureSearchEnginesInitialized(),
      ensureTextTemplatesInitialized(),
      ensureContextActionsInitialized(),
    ]);
    const enabledEngines = searchEngines.filter((engine) => engine.enabled);
    const desired: chrome.contextMenus.CreateProperties[] = [
      {
        contexts: ROOT_MENU_CONTEXTS,
        id: CONTEXT_MENU_ROOT_ID,
        title: APP_NAME,
      },
      {
        contexts: ROOT_MENU_CONTEXTS,
        id: CONTEXT_MENU_NOTION_CLIP_ID,
        parentId: CONTEXT_MENU_ROOT_ID,
        title: t("contextMenu.notionClip"),
      },
      {
        contexts: ROOT_MENU_CONTEXTS,
        id: CONTEXT_MENU_NOTION_SEPARATOR_ID,
        parentId: CONTEXT_MENU_ROOT_ID,
        type: "separator",
      },
    ];

    if (enabledEngines.length > 0) {
      desired.push({
        contexts: ["selection"],
        id: CONTEXT_MENU_SEARCH_PARENT_ID,
        parentId: CONTEXT_MENU_ROOT_ID,
        title: t("contextMenu.search"),
      });

      for (const engine of enabledEngines) {
        desired.push({
          contexts: ["selection"],
          id: `${CONTEXT_MENU_SEARCH_PREFIX}${engine.id}`,
          parentId: CONTEXT_MENU_SEARCH_PARENT_ID,
          title: engine.name,
        });
      }

      const groups = await ensureSearchEngineGroupsInitialized();
      const enabledGroups = groups.filter(
        (group) =>
          group.enabled &&
          resolveGroupSearchEngines(group, searchEngines).length > 0
      );

      if (enabledGroups.length > 0) {
        desired.push({
          contexts: ["selection"],
          id: CONTEXT_MENU_BATCH_SEARCH_PARENT_ID,
          parentId: CONTEXT_MENU_ROOT_ID,
          title: t("contextMenu.batchSearch"),
        });

        for (const group of enabledGroups) {
          desired.push({
            contexts: ["selection"],
            id: `${CONTEXT_MENU_BATCH_SEARCH_PREFIX}${group.id}`,
            parentId: CONTEXT_MENU_BATCH_SEARCH_PARENT_ID,
            title: group.name,
          });
        }
      }

      desired.push({
        contexts: ["page", "selection"],
        id: CONTEXT_MENU_SEARCH_SEPARATOR_ID,
        parentId: CONTEXT_MENU_ROOT_ID,
        type: "separator",
      });
    }

    desired.push({
      contexts: ROOT_MENU_CONTEXTS,
      id: CONTEXT_MENU_COPY_TITLE_LINK_ID,
      parentId: CONTEXT_MENU_ROOT_ID,
      title: t("contextMenu.copyTitleLink"),
    });

    for (const format of CONTEXT_MENU_LINK_FORMATS) {
      const label = LINK_FORMAT_LABELS.get(format) ?? format;
      desired.push({
        contexts: ROOT_MENU_CONTEXTS,
        id: `${CONTEXT_MENU_COPY_LINK_PREFIX}${format}`,
        parentId: CONTEXT_MENU_COPY_TITLE_LINK_ID,
        title: label,
      });
    }

    desired.push(
      createQrCodeMenuItem(),
      createBuiltinSeparatorItem(),
      ...createAiGroupMenuItems(actions)
    );

    desired.push({
      contexts: ROOT_MENU_CONTEXTS,
      id: CONTEXT_MENU_CUSTOM_SEPARATOR_ID,
      parentId: CONTEXT_MENU_ROOT_ID,
      type: "separator",
    });

    desired.push(createCalendarMenuItem());

    const visibleTemplates = templates.filter((template) => !template.hidden);

    if (visibleTemplates.length > 0) {
      desired.push({
        contexts: ROOT_MENU_CONTEXTS,
        id: CONTEXT_MENU_TEMPLATE_ROOT_ID,
        parentId: CONTEXT_MENU_ROOT_ID,
        title: t("contextMenu.templates"),
      });

      for (const template of visibleTemplates) {
        desired.push({
          contexts: ROOT_MENU_CONTEXTS,
          id: `${CONTEXT_MENU_TEMPLATE_PREFIX}${template.id}`,
          parentId: CONTEXT_MENU_TEMPLATE_ROOT_ID,
          title: template.title,
        });
      }

      desired.push({
        contexts: ROOT_MENU_CONTEXTS,
        id: CONTEXT_MENU_TEMPLATE_SEPARATOR_ID,
        parentId: CONTEXT_MENU_ROOT_ID,
        type: "separator",
      });
    }

    desired.push({
      contexts: ROOT_MENU_CONTEXTS,
      id: CONTEXT_MENU_SETTINGS_ID,
      parentId: CONTEXT_MENU_ROOT_ID,
      title: t("contextMenu.settings"),
    });

    await reconcileContextMenus(desired);
    return true;
  } catch (error) {
    await debugLog(
      "refreshContextMenus",
      "failed",
      { error: formatErrorLog("", {}, error) },
      "error"
    );
    return false;
  }
}

export function refreshContextMenus(): Promise<boolean> {
  return updateContextMenus("refresh");
}

function scheduleContextMenus(mode: "refresh" | "recover"): Promise<void> {
  contextMenuRefreshQueue = contextMenuRefreshQueue
    .catch((error) => {
      debugLogSilently(
        "scheduleContextMenus",
        "recovered from previous refresh failure",
        { error }
      );
    })
    .then(async () => {
      const succeeded = await updateContextMenus(mode);
      if (!succeeded) {
        await refreshContextMenus();
      }
    });
  ignoreRejection(
    contextMenuRefreshQueue,
    "context_menu_registry: scheduled refresh queue error"
  );
  return contextMenuRefreshQueue;
}

export function scheduleRefreshContextMenus(): Promise<void> {
  return scheduleContextMenus("refresh");
}

export function scheduleContextMenuRecovery(): Promise<void> {
  return scheduleContextMenus("recover");
}
