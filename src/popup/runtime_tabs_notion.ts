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
import type { PopupRuntime } from "@/popup/runtime";
import { hasChromeApi } from "@/popup/runtime_chrome";

export function createNotionTabs(
  isExtensionPage: boolean
): Pick<
  PopupRuntime,
  "watchNotionTab" | "readNotionArticle" | "readNotionArticleContent"
> {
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

  return { readNotionArticle, readNotionArticleContent, watchNotionTab };
}
