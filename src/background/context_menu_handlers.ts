import { Result } from "@praha/byethrow";
import {
  ensureSearchEngineGroupsInitialized,
  ensureSearchEnginesInitialized,
  ensureTextTemplatesInitialized,
} from "@/background/context_menu_storage";
import { t } from "@/i18n";
import { resolveGroupSearchEngines } from "@/search_engine_groups";
import { buildEngineSearchUrl } from "@/search_engines";
import { debugLog } from "@/utils/debug_log";
import { formatErrorLog } from "@/utils/errors";
import { ignoreRejection } from "@/utils/ignore_rejection";
import { showNotification } from "@/utils/notifications";

const LINE_BREAK_PATTERN = /\r\n|\n|\r/;

function splitSelectionQueries(selectionText: string): string[] {
  return selectionText
    .split(LINE_BREAK_PATTERN)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

function readSelectionTextInPage(): string {
  let active: Element | null = document.activeElement;
  while (active?.shadowRoot?.activeElement) {
    active = active.shadowRoot.activeElement;
  }
  if (
    active instanceof HTMLTextAreaElement ||
    active instanceof HTMLInputElement
  ) {
    const { selectionEnd, selectionStart } = active;
    if (
      typeof selectionStart === "number" &&
      typeof selectionEnd === "number" &&
      selectionStart !== selectionEnd
    ) {
      return active.value.slice(selectionStart, selectionEnd);
    }
  }
  return window.getSelection()?.toString() ?? "";
}

async function resolveSelectionText(
  info: chrome.contextMenus.OnClickData,
  tabId: number | undefined
): Promise<string> {
  const fallback = info.selectionText ?? "";
  if (tabId === undefined) {
    return fallback;
  }

  const frameId = info.frameId ?? 0;
  try {
    const results = await chrome.scripting.executeScript({
      func: readSelectionTextInPage,
      target: { frameIds: [frameId], tabId },
    });
    const injected = results[0]?.result;
    if (typeof injected === "string" && injected.trim().length > 0) {
      return injected;
    }
  } catch (error) {
    await ignoreRejection(
      debugLog(
        "resolveSelectionText",
        "chrome.scripting.executeScript failed",
        {
          error: formatErrorLog("", {}, error),
          frameId,
          tabId,
        },
        "error"
      ),
      "context_menu_handlers: resolveSelectionText error"
    );
  }
  return fallback;
}

export async function handleSearchEngineClick(
  engineId: string,
  info: chrome.contextMenus.OnClickData,
  tab?: chrome.tabs.Tab
): Promise<void> {
  const { selectionText } = info;
  if (!selectionText) {
    return;
  }

  const searchEngines = await ensureSearchEnginesInitialized();
  const engine = searchEngines.find((e) => e.id === engineId);
  if (!engine?.enabled) {
    return;
  }

  const resolvedSelectionText = await resolveSelectionText(info, tab?.id);
  const queries = splitSelectionQueries(resolvedSelectionText);
  if (queries.length === 0) {
    return;
  }

  await Promise.all(
    queries.map(async (query) => {
      const searchUrl = buildEngineSearchUrl(engine, {
        query,
        title: tab?.title,
        url: tab?.url ?? info.pageUrl,
      });
      try {
        await chrome.tabs.create({ url: searchUrl });
      } catch (error) {
        ignoreRejection(
          debugLog(
            "handleSearchEngineClick",
            "chrome.tabs.create failed",
            {
              engineId,
              error: formatErrorLog("", {}, error),
              searchUrl,
              selectionText,
            },
            "error"
          ),
          "context_menu_handlers: search engine click error"
        );
      }
    })
  );
}

export async function handleBatchSearchClick(
  groupId: string,
  info: chrome.contextMenus.OnClickData,
  tab?: chrome.tabs.Tab
): Promise<void> {
  const { selectionText } = info;
  if (!selectionText) {
    return;
  }

  const [groups, engines] = await Promise.all([
    ensureSearchEngineGroupsInitialized(),
    ensureSearchEnginesInitialized(),
  ]);

  const group = groups.find((g) => g.id === groupId);
  if (!group?.enabled) {
    return;
  }

  const resolvedSelectionText = await resolveSelectionText(info, tab?.id);
  const queries = splitSelectionQueries(resolvedSelectionText);
  if (queries.length === 0) {
    return;
  }

  const enabledEngines = resolveGroupSearchEngines(group, engines);

  const results = await Promise.all(
    queries.flatMap((query) =>
      enabledEngines.map((engine) =>
        Result.try({
          catch: () => engine.name,
          try: async () => {
            const url = buildEngineSearchUrl(engine, {
              query,
              title: tab?.title,
              url: tab?.url ?? info.pageUrl,
            });
            await chrome.tabs.create({ url });
          },
        })
      )
    )
  );

  const failedNames = [
    ...new Set(results.filter(Result.isFailure).map((result) => result.error)),
  ];
  if (failedNames.length > 0) {
    await showNotification({
      message: failedNames.join("、"),
      title: t("searchGroups.openFailed"),
    });
  }
}

export async function handleTemplateClick(
  tabId: number,
  templateId: string
): Promise<void> {
  const templates = await ensureTextTemplatesInitialized();
  const template = templates.find((item) => item.id === templateId);
  if (!template) {
    return;
  }

  try {
    await chrome.tabs.sendMessage(tabId, {
      action: "pasteTemplate",
      content: template.content,
    });
  } catch (error) {
    ignoreRejection(
      debugLog(
        "handleTemplateClick",
        "Failed to paste template. Content script may not be loaded on this page.",
        {
          error: formatErrorLog("sendMessage error", {}, error),
          tabId,
          templateId,
        },
        "error"
      ),
      "context_menu_handlers: template click error"
    );
  }
}
