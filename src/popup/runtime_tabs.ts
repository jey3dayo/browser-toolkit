import { Result } from "@praha/byethrow";
import {
  NOTION_TAB_LOAD_POLL_MS,
  NOTION_TAB_LOAD_WAIT_MS,
} from "@/constants/timeouts";
import {
  captureNotionArticle,
  type NotionArticleMetadata,
  readNotionArticleMetadata,
} from "@/popup/notion_article";
import { readNotionArticleBlocks } from "@/popup/notion_article_blocks";
import { captureNotionArticleBody } from "@/popup/notion_article_body";
import {
  canSurfaceRender,
  getPaneSurfacePage,
  paneHashQuery,
} from "@/popup/panes";
import type {
  ActiveTabInfo,
  FocusOverrideDiagnosticSnapshot,
  PopupRuntime,
} from "@/popup/runtime";
import { hasChromeApi, wrapChromeApi } from "@/popup/runtime_chrome";
import { toErrorMessage } from "@/utils/errors";
import { matchesAnyPattern } from "@/utils/url-pattern";

const SEARCH_RESULT_TAB_MATCH_PATTERNS = [
  "*://www.google.com/search*",
  "*://www.google.co.jp/search*",
];

const WEB_PAGE_URL_PREFIXES = ["http://", "https://"];

function pickMostRecentlyAccessedTab(
  tabs: chrome.tabs.Tab[]
): chrome.tabs.Tab | null {
  let picked: chrome.tabs.Tab | null = null;
  for (const tab of tabs) {
    if (tab.id === undefined) {
      continue;
    }
    if (picked === null) {
      picked = tab;
      continue;
    }
    const candidate: number | undefined = tab.lastAccessed;
    const current: number | undefined = picked.lastAccessed;
    if (typeof candidate !== "number") {
      continue;
    }
    if (typeof current !== "number" || candidate > current) {
      picked = tab;
    }
  }
  return picked;
}

function pickMostRecentlyAccessedTabId(tabs: chrome.tabs.Tab[]): number | null {
  return pickMostRecentlyAccessedTab(tabs)?.id ?? null;
}

function isWebPageUrl(url: string | undefined): url is string {
  return (
    url !== undefined &&
    WEB_PAGE_URL_PREFIXES.some((prefix) => url.startsWith(prefix))
  );
}

function tabInfo(tab: chrome.tabs.Tab, id: number): ActiveTabInfo {
  const { pendingUrl, status, title, url } = tab;
  return {
    id,
    ...(status === "loading" && { loading: true }),
    ...(pendingUrl && { pendingUrl }),
    title,
    url,
  };
}

export type PopupTabsRuntime = Pick<
  PopupRuntime,
  | "getActiveTab"
  | "getActiveTabId"
  | "getTab"
  | "getRecentWebTab"
  | "watchNotionTab"
  | "readNotionArticle"
  | "readNotionArticleContent"
  | "getSearchResultTabId"
  | "matchesFocusOverridePatterns"
  | "diagnoseFocusOverride"
  | "reloadTab"
  | "sendMessageToBackground"
  | "sendMessageToTab"
  | "openOptionsPane"
  | "openUrl"
>;

export function createPopupTabs(isExtensionPage: boolean): PopupTabsRuntime {
  const getActiveTab: PopupRuntime["getActiveTab"] = async (options) => {
    if (!hasChromeApi(isExtensionPage, "tabs")) {
      return Result.succeed(null);
    }
    const extensionUrlPrefix = chrome.runtime.getURL("");
    return await wrapChromeApi<ActiveTabInfo | null>((resolve, reject) => {
      const resolveFromWebTabs = (): void => {
        chrome.tabs.query({ currentWindow: true }, (tabs) => {
          const fallbackErr = chrome.runtime.lastError;
          if (fallbackErr) {
            reject(new Error(fallbackErr.message));
            return;
          }
          const picked = pickMostRecentlyAccessedTab(
            tabs.filter((tab) => isWebPageUrl(tab.url))
          );
          const pickedId = picked?.id;
          if (!picked || pickedId === undefined) {
            resolve(null);
            return;
          }
          resolve(tabInfo(picked, pickedId));
        });
      };

      chrome.tabs.query(
        {
          active: true,
          currentWindow: true,
        },
        (result) => {
          const err = chrome.runtime.lastError;
          if (err) {
            reject(new Error(err.message));
            return;
          }
          const [tab] = result;
          const id = tab?.id;
          if (id === undefined) {
            resolve(null);
            return;
          }
          const url = tab?.url;
          if (options?.fallbackToWebTab === false && !isWebPageUrl(url)) {
            resolve(null);
            return;
          }
          if (
            url === undefined ||
            url.startsWith(extensionUrlPrefix) ||
            url.startsWith("chrome://")
          ) {
            resolveFromWebTabs();
            return;
          }
          resolve(tabInfo(tab, id));
        }
      );
    }, "タブ情報の取得に失敗しました");
  };

  const getTab: PopupRuntime["getTab"] = async (tabId) => {
    if (!hasChromeApi(isExtensionPage, "tabs")) {
      return Result.succeed(null);
    }
    return await Result.try({
      catch: (error) => toErrorMessage(error, "タブ情報の取得に失敗しました"),
      try: async () => tabInfo(await chrome.tabs.get(tabId), tabId),
    });
  };

  const getRecentWebTab: PopupRuntime["getRecentWebTab"] = async () => {
    if (!hasChromeApi(isExtensionPage, "tabs")) {
      return Result.succeed(null);
    }
    return await Result.try({
      catch: (error) => toErrorMessage(error, "タブ情報の取得に失敗しました"),
      try: async () => {
        const origin = await chrome.tabs.getCurrent();
        if (!origin) {
          return null;
        }
        const tabs = await chrome.tabs.query({ windowId: origin.windowId });
        const picked = pickMostRecentlyAccessedTab(
          tabs.filter(
            (tab) =>
              tab.id !== origin.id &&
              (tab.url === undefined ||
                isWebPageUrl(tab.url) ||
                isWebPageUrl(tab.pendingUrl))
          )
        );
        if (
          !picked ||
          picked.id === undefined ||
          !(isWebPageUrl(picked.url) || isWebPageUrl(picked.pendingUrl))
        ) {
          return null;
        }
        return tabInfo(picked, picked.id);
      },
    });
  };

  const watchNotionTab: PopupRuntime["watchNotionTab"] = (tab) => {
    if (!hasChromeApi(isExtensionPage, "tabs")) {
      return {
        changed: () => false,
        expired: () => new Promise<void>(() => undefined),
        reloads: () => 0,
        settled: () => Promise.resolve(),
        stop: () => undefined,
      };
    }
    let gone = false;
    let stopped = false;
    let loading = false;
    let statusNotifications = 0;
    let limitReached = false;
    let limitTimer: ReturnType<typeof setTimeout> | undefined;
    let reachLimit: () => void = () => undefined;
    const limit = new Promise<void>((resolve) => {
      reachLimit = resolve;
    });
    let currentUrl = tab.url;
    let reloads = 0;
    const changed = () => gone || currentUrl !== tab.url;
    const waiters = new Set<() => void>();
    const notifyWaiters = () => {
      for (const check of [...waiters]) {
        check();
      }
    };
    const onUpdated = (
      id: number,
      update: { url?: string; status?: string }
    ) => {
      if (id !== tab.id) {
        return;
      }
      if (update.url !== undefined) {
        currentUrl = update.url;
      }
      if (update.status !== undefined) {
        statusNotifications += 1;
        loading = update.status === "loading";
      }
      if (update.status === "loading") {
        reloads += 1;
      }
      notifyWaiters();
    };
    const onRemoved = (id: number) => {
      if (id === tab.id) {
        gone = true;
        notifyWaiters();
      }
    };
    chrome.tabs.onUpdated?.addListener(onUpdated);
    chrome.tabs.onRemoved?.addListener(onRemoved);
    const onReplaced = (_added: number, removed: number) => onRemoved(removed);
    chrome.tabs.onReplaced?.addListener(onReplaced);
    const isLoadingNow = async () => {
      try {
        return (await chrome.tabs.get(tab.id)).status === "loading";
      } catch {
        return false;
      }
    };
    const syncWithTab = async () => {
      const notificationsBefore = statusNotifications;
      const loadingNow = await isLoadingNow();
      if (loadingNow && reloads === 0) {
        reloads = 1;
      }
      if (statusNotifications === notificationsBefore) {
        loading = loadingNow;
      }
    };
    const initialRead = syncWithTab();
    const startLimitClock = () => {
      if (limitTimer !== undefined || stopped) {
        return;
      }
      limitTimer = setTimeout(() => {
        limitReached = true;
        reachLimit();
        notifyWaiters();
      }, NOTION_TAB_LOAD_WAIT_MS);
    };
    const loadFinished = () => !loading || changed() || stopped;
    return {
      changed,
      expired: () => {
        startLimitClock();
        return limit;
      },
      reloads: () => reloads,
      settled: async () => {
        await initialRead;
        if (loadFinished() || limitReached) {
          return;
        }
        startLimitClock();
        await new Promise<void>((resolve) => {
          const release = () => {
            clearInterval(poll);
            waiters.delete(check);
            resolve();
          };
          const check = () => {
            if (loadFinished() || limitReached) {
              release();
            }
          };
          const poll = setInterval(() => {
            syncWithTab().then(notifyWaiters);
          }, NOTION_TAB_LOAD_POLL_MS);
          waiters.add(check);
        });
      },
      stop: () => {
        stopped = true;
        clearTimeout(limitTimer);
        chrome.tabs.onUpdated?.removeListener(onUpdated);
        chrome.tabs.onRemoved?.removeListener(onRemoved);
        chrome.tabs.onReplaced?.removeListener(onReplaced);
        notifyWaiters();
      },
    };
  };

  const readNotionArticle: PopupRuntime["readNotionArticle"] = async (tab) => {
    if (!hasChromeApi(isExtensionPage, "scripting")) {
      return Result.fail("unavailable");
    }
    try {
      const results = await chrome.scripting.executeScript({
        args: [tab.url],
        func: captureNotionArticle,
        target: { tabId: tab.id },
      });
      const snapshot = results[0]?.result;
      if (snapshot === null) {
        return Result.fail("tab-changed");
      }
      const article = readNotionArticleMetadata(snapshot, tab.url);
      if (!article) {
        return Result.fail("unavailable");
      }
      const images: NotionArticleMetadata["images"] = {};
      for (const source of tab.imageSources) {
        const url = article.images?.[source];
        if (url) {
          images[source] = url;
        }
      }
      return Result.succeed({ ...article, images });
    } catch {
      return Result.fail("unavailable");
    }
  };

  const readNotionArticleContent: PopupRuntime["readNotionArticleContent"] =
    async (tab) => {
      if (!hasChromeApi(isExtensionPage, "scripting")) {
        return Result.fail("unavailable");
      }
      try {
        const results = await chrome.scripting.executeScript({
          args: [tab.url],
          func: captureNotionArticleBody,
          target: { tabId: tab.id },
        });
        const snapshot = results[0]?.result;
        if (snapshot === null) {
          return Result.fail("tab-changed");
        }
        return readNotionArticleBlocks(snapshot);
      } catch {
        return Result.fail("unavailable");
      }
    };

  const getActiveTabId: PopupRuntime["getActiveTabId"] = async () => {
    const activeTab = await getActiveTab();
    if (Result.isFailure(activeTab)) {
      return activeTab;
    }
    return Result.succeed(activeTab.value?.id ?? null);
  };

  const getSearchResultTabId: PopupRuntime["getSearchResultTabId"] =
    async () => {
      if (!hasChromeApi(isExtensionPage, "tabs")) {
        return Result.succeed(null);
      }
      return await wrapChromeApi<number | null>((resolve, reject) => {
        chrome.tabs.query(
          { url: SEARCH_RESULT_TAB_MATCH_PATTERNS },
          (result) => {
            const err = chrome.runtime.lastError;
            if (err) {
              reject(new Error(err.message));
              return;
            }
            resolve(pickMostRecentlyAccessedTabId(result));
          }
        );
      }, "検索結果タブの取得に失敗しました");
    };

  const matchesFocusOverridePatterns: PopupRuntime["matchesFocusOverridePatterns"] =
    (patterns, url) => {
      if (!url.trim()) {
        return false;
      }
      return matchesAnyPattern(patterns, url);
    };

  const diagnoseFocusOverride: PopupRuntime["diagnoseFocusOverride"] = async (
    tabId
  ) => {
    if (!hasChromeApi(isExtensionPage, "scripting")) {
      return Result.fail(
        "拡張機能として開いてください（chrome-extension://...）"
      );
    }

    return await Result.try({
      catch: (error) =>
        toErrorMessage(error, "フォーカス維持の診断に失敗しました"),
      try: async () => {
        const injected = await chrome.scripting.executeScript<
          [],
          FocusOverrideDiagnosticSnapshot
        >({
          func: () => ({
            hasFocus: document.hasFocus(),
            hidden: document.hidden,
            markerPresent:
              document.documentElement?.getAttribute(
                "data-mbu-focus-override-applied"
              ) === "true",
            visibilityState: document.visibilityState,
          }),
          target: { tabId },
          world: "MAIN",
        });

        const snapshot = injected.at(0)?.result;
        if (!snapshot) {
          throw new Error("診断結果を取得できませんでした");
        }
        return snapshot;
      },
    });
  };

  const reloadTab: PopupRuntime["reloadTab"] = async (tabId) => {
    if (!hasChromeApi(isExtensionPage, "tabs")) {
      return Result.fail(
        "拡張機能として開いてください（chrome-extension://...）"
      );
    }

    return await wrapChromeApi<void>((resolve, reject) => {
      chrome.tabs.reload(tabId, undefined, () => {
        const err = chrome.runtime.lastError;
        if (err) {
          reject(new Error(err.message));
          return;
        }
        resolve();
      });
    }, "タブの再読み込みに失敗しました");
  };

  const sendMessageToBackground: PopupRuntime["sendMessageToBackground"] =
    async <TRequest, TResponse>(
      message: TRequest
    ): Promise<Result.Result<TResponse, string>> => {
      if (!hasChromeApi(isExtensionPage, "runtime")) {
        return Result.fail(
          "拡張機能として開いてください（chrome-extension://...）"
        );
      }
      return await wrapChromeApi<TResponse>((resolve, reject) => {
        chrome.runtime.sendMessage(message, (response) => {
          const err = chrome.runtime.lastError;
          if (err) {
            reject(new Error(err.message));
            return;
          }
          resolve(response as TResponse);
        });
      }, "バックグラウンドへのメッセージ送信に失敗しました");
    };

  const sendMessageToTab: PopupRuntime["sendMessageToTab"] = async <
    TRequest,
    TResponse,
  >(
    tabId: number,
    message: TRequest
  ): Promise<Result.Result<TResponse, string>> => {
    if (!hasChromeApi(isExtensionPage, "tabs")) {
      return Result.fail(
        "拡張機能として開いてください（chrome-extension://...）"
      );
    }
    return await wrapChromeApi<TResponse>((resolve, reject) => {
      chrome.tabs.sendMessage(tabId, message, (response) => {
        const err = chrome.runtime.lastError;
        if (err) {
          reject(new Error(err.message));
          return;
        }
        resolve(response as TResponse);
      });
    }, "タブへのメッセージ送信に失敗しました");
  };

  const openOptionsPane: PopupRuntime["openOptionsPane"] = async (
    paneId,
    options
  ) => {
    if (!hasChromeApi(isExtensionPage, "tabs")) {
      return Result.fail(
        "拡張機能として開いてください（chrome-extension://...）"
      );
    }

    const focusQuery = paneHashQuery(options);
    const page =
      options?.surface && canSurfaceRender(options.surface, paneId)
        ? `${options.surface}.html`
        : getPaneSurfacePage(paneId);
    return await wrapChromeApi<void>((resolve, reject) => {
      chrome.tabs.create(
        { url: chrome.runtime.getURL(`${page}#${paneId}${focusQuery}`) },
        () => {
          const err = chrome.runtime.lastError;
          if (err) {
            reject(new Error(err.message));
            return;
          }
          resolve();
        }
      );
    }, "設定ページを開けませんでした");
  };

  const openUrl: PopupRuntime["openUrl"] = (url) => {
    const trimmed = url.trim();
    if (!trimmed) {
      return;
    }
    if (hasChromeApi(isExtensionPage, "tabs")) {
      chrome.tabs.create({ url: trimmed });
      return;
    }
    window.open(trimmed, "_blank", "noopener,noreferrer");
  };

  return {
    diagnoseFocusOverride,
    getActiveTab,
    getActiveTabId,
    getRecentWebTab,
    getSearchResultTabId,
    getTab,
    matchesFocusOverridePatterns,
    openOptionsPane,
    openUrl,
    readNotionArticle,
    readNotionArticleContent,
    reloadTab,
    sendMessageToBackground,
    sendMessageToTab,
    watchNotionTab,
  };
}
