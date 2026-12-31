import { Result } from "@praha/byethrow";
import type { JSDOM } from "jsdom";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vite-plus/test";
import {
  NOTION_TAB_LOAD_POLL_MS,
  NOTION_TAB_LOAD_WAIT_MS,
} from "@/constants/timeouts";
import { createPopupRuntime } from "@/popup/runtime";
import {
  createPopupChromeStub,
  type PopupChromeStub,
} from "../helpers/popupChromeStub";
import { createPopupDom } from "../helpers/popupDom";

describe("createPopupRuntime", () => {
  let dom: JSDOM;
  let chromeStub: PopupChromeStub;

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe("when running outside the extension page", () => {
    beforeEach(() => {
      dom = createPopupDom("https://example.com/popup.html");
      chromeStub = createPopupChromeStub();
      vi.stubGlobal("window", dom.window);
      vi.stubGlobal("document", dom.window.document);
      vi.stubGlobal("navigator", dom.window.navigator);
      vi.stubGlobal("chrome", chromeStub);
    });

    it("refuses to send extension messages from a web preview", async () => {
      const runtime = createPopupRuntime();
      const message = { action: "preview-test" };

      expect(
        Result.isFailure(await runtime.sendMessageToBackground(message))
      ).toBe(true);
      expect(Result.isFailure(await runtime.sendMessageToTab(1, message))).toBe(
        true
      );
      expect(chromeStub.runtime.sendMessage).not.toHaveBeenCalled();
      expect(chromeStub.tabs.sendMessage).not.toHaveBeenCalled();
    });

    it.each(["notionApiToken", "notionForms"] as const)(
      "blocks preview reads and removal of private Notion data (%s)",
      async (key) => {
        const runtime = createPopupRuntime();
        const storageKey = `mbu:popup:local:${key}`;
        const storedValue = JSON.stringify("test-only");
        dom.window.localStorage.setItem(storageKey, storedValue);

        expect(Result.isFailure(await runtime.storageLocalGet([key]))).toBe(
          true
        );
        expect(Result.isFailure(await runtime.storageLocalRemove(key))).toBe(
          true
        );
        expect(dom.window.localStorage.getItem(storageKey)).toBe(storedValue);
        expect(chromeStub.storage.local.get).not.toHaveBeenCalled();
        expect(chromeStub.storage.local.remove).not.toHaveBeenCalled();
      }
    );

    it("uses localStorage fallback for sync/local storage operations", async () => {
      const runtime = createPopupRuntime();

      const setResult = await runtime.storageSyncSet({
        linkFormat: "markdown",
      });
      expect(Result.isSuccess(setResult)).toBe(true);
      expect(chromeStub.storage.sync.set).not.toHaveBeenCalled();

      const getSyncResult = await runtime.storageSyncGet(["linkFormat"]);
      expect(Result.isSuccess(getSyncResult)).toBe(true);
      if (Result.isSuccess(getSyncResult)) {
        expect(getSyncResult.value.linkFormat).toBe("markdown");
      }

      const localSetResult = await runtime.storageLocalSet({
        openaiApiToken: "sk-test",
      });
      expect(Result.isSuccess(localSetResult)).toBe(true);
      expect(chromeStub.storage.local.set).not.toHaveBeenCalled();

      const removeResult = await runtime.storageLocalRemove("openaiApiToken");
      expect(Result.isSuccess(removeResult)).toBe(true);
      expect(chromeStub.storage.local.remove).not.toHaveBeenCalled();

      const getLocalResult = await runtime.storageLocalGet(["openaiApiToken"]);
      expect(Result.isSuccess(getLocalResult)).toBe(true);
      if (Result.isSuccess(getLocalResult)) {
        expect(getLocalResult.value.openaiApiToken).toBeUndefined();
      }
    });
  });

  describe("when running as an extension page", () => {
    beforeEach(() => {
      dom = createPopupDom();
      chromeStub = createPopupChromeStub();
      vi.stubGlobal("window", dom.window);
      vi.stubGlobal("document", dom.window.document);
      vi.stubGlobal("navigator", dom.window.navigator);
      vi.stubGlobal("chrome", chromeStub);
    });

    it("preserves Chrome delivery errors for both message destinations", async () => {
      const runtime = createPopupRuntime();
      const message = { action: "delivery-test" };
      const backgroundError = "Background disconnected";
      const tabError = "Tab disconnected";
      chromeStub.runtime.sendMessage.mockImplementationOnce(
        (_message: unknown, callback: (response: unknown) => void) => {
          chromeStub.runtime.lastError = { message: backgroundError };
          callback(undefined);
        }
      );
      chromeStub.tabs.sendMessage.mockImplementationOnce(
        (
          _tabId: number,
          _message: unknown,
          callback: (response: unknown) => void
        ) => {
          chromeStub.runtime.lastError = { message: tabError };
          callback(undefined);
        }
      );

      await expect(runtime.sendMessageToBackground(message)).resolves.toEqual(
        Result.fail(backgroundError)
      );
      await expect(runtime.sendMessageToTab(1, message)).resolves.toEqual(
        Result.fail(tabError)
      );
    });

    it.each([
      { reason: "tab-changed", results: [{ result: null }] },
      { reason: "unavailable", results: [] },
    ] as const)(
      "reports $reason when article metadata cannot be read",
      async ({ results, reason }) => {
        chromeStub.scripting.executeScript.mockResolvedValueOnce([...results]);
        await expect(
          createPopupRuntime().readNotionArticle({
            id: 10,
            imageSources: ["main-image"],
            url: "https://example.com/article",
          })
        ).resolves.toEqual(Result.fail(reason));
      }
    );

    it("selects a valid cover URL after an invalid OG image without fetching it", async () => {
      const tab = {
        id: 10,
        imageSources: ["main-image"] as const,
        url: "https://news.example.com/article",
      };
      const coverUrl = "https://images.example.com/cover.jpg";
      const { executeScript } = chromeStub.scripting;
      executeScript.mockResolvedValueOnce([
        {
          result: {
            descriptions: [],
            icons: [],
            metaAuthors: [],
            ogImages: ["https://203.0.113.1/not-public.jpg"],
            publishedTimes: [],
            structured: [{ "@type": "Article", image: coverUrl, url: tab.url }],
          },
        },
      ]);
      const fetchCover = vi
        .fn<typeof fetch>()
        .mockRejectedValue(new Error("Unavailable"));
      vi.stubGlobal("fetch", fetchCover);
      const runtime = createPopupRuntime();

      await expect(runtime.readNotionArticle(tab)).resolves.toEqual(
        Result.succeed({ images: { "main-image": coverUrl } })
      );
      expect(executeScript).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ args: [tab.url], target: { tabId: tab.id } })
      );
      expect(fetchCover).not.toHaveBeenCalled();
    });

    it("returns only the requested image sources", async () => {
      const tab = {
        id: 10,
        imageSources: ["site-icon"] as const,
        url: "https://news.example.com/article",
      };
      chromeStub.scripting.executeScript.mockResolvedValueOnce([
        {
          result: {
            descriptions: [],
            icons: ["https://news.example.com/favicon.png"],
            metaAuthors: [],
            ogImages: ["https://images.example.com/cover.jpg"],
            publishedTimes: [],
            structured: [
              {
                "@type": "Article",
                author: { image: "https://images.example.com/avatar.jpg" },
                url: tab.url,
              },
            ],
          },
        },
      ]);
      const runtime = createPopupRuntime();

      await expect(runtime.readNotionArticle(tab)).resolves.toEqual(
        Result.succeed({
          images: { "site-icon": "https://news.example.com/favicon.png" },
        })
      );
    });

    describe("readNotionArticleContent", () => {
      const tab = { id: 10, url: "https://news.example.com/article" };

      it("converts a valid body snapshot into blocks for the requested tab", async () => {
        chromeStub.scripting.executeScript.mockResolvedValueOnce([
          {
            result: {
              nodes: [{ children: ["Body text"], tag: "p" }],
              truncated: false,
            },
          },
        ]);
        const runtime = createPopupRuntime();

        await expect(runtime.readNotionArticleContent(tab)).resolves.toEqual(
          Result.succeed({
            blocks: [
              {
                paragraph: {
                  rich_text: [{ text: { content: "Body text" }, type: "text" }],
                },
                type: "paragraph",
              },
            ],
            truncated: false,
          })
        );
        expect(
          chromeStub.scripting.executeScript
        ).toHaveBeenCalledExactlyOnceWith(
          expect.objectContaining({
            args: [tab.url],
            target: { tabId: tab.id },
          })
        );
      });

      it("reports tab-changed when the page URL no longer matches", async () => {
        chromeStub.scripting.executeScript.mockResolvedValueOnce([
          { result: null },
        ]);
        const runtime = createPopupRuntime();

        await expect(runtime.readNotionArticleContent(tab)).resolves.toEqual(
          Result.fail("tab-changed")
        );
      });

      it("reports empty when the snapshot has no body", async () => {
        chromeStub.scripting.executeScript.mockResolvedValueOnce([
          { result: { nodes: [], truncated: false } },
        ]);
        const runtime = createPopupRuntime();

        await expect(runtime.readNotionArticleContent(tab)).resolves.toEqual(
          Result.fail("empty")
        );
      });

      it("reports unavailable when the script cannot run", async () => {
        chromeStub.scripting.executeScript.mockRejectedValueOnce(
          new Error("Cannot access page")
        );
        const runtime = createPopupRuntime();

        await expect(runtime.readNotionArticleContent(tab)).resolves.toEqual(
          Result.fail("unavailable")
        );
      });
    });

    it("delegates storage reads to the matching Chrome storage area", async () => {
      chromeStub.storage.sync.get.mockImplementation(
        (_keys: unknown, callback?: (items: unknown) => void) => {
          chromeStub.runtime.lastError = null;
          callback?.({ linkFormat: "html" });
        }
      );
      chromeStub.storage.local.get.mockImplementation(
        (_keys: unknown, callback?: (items: unknown) => void) => {
          chromeStub.runtime.lastError = null;
          callback?.({ openaiApiToken: "sk-live" });
        }
      );

      const runtime = createPopupRuntime();
      const syncResult = await runtime.storageSyncGet(["linkFormat"]);
      const localResult = await runtime.storageLocalGet(["openaiApiToken"]);

      expect(chromeStub.storage.sync.get).toHaveBeenCalledWith(
        ["linkFormat"],
        expect.any(Function)
      );
      expect(chromeStub.storage.local.get).toHaveBeenCalledWith(
        ["openaiApiToken"],
        expect.any(Function)
      );

      expect(Result.isSuccess(syncResult)).toBe(true);
      expect(Result.isSuccess(localResult)).toBe(true);
      if (Result.isSuccess(syncResult)) {
        expect(syncResult.value.linkFormat).toBe("html");
      }
      if (Result.isSuccess(localResult)) {
        expect(localResult.value.openaiApiToken).toBe("sk-live");
      }
    });

    it("opens the surface page that hosts the requested pane", async () => {
      const runtime = createPopupRuntime();
      const result = await runtime.openOptionsPane("pane-settings", {
        focus: "token",
      });

      expect(Result.isSuccess(result)).toBe(true);
      expect(chromeStub.runtime.getURL).toHaveBeenCalledWith(
        "options.html#pane-settings?focus=token"
      );
      expect(chromeStub.tabs.create).toHaveBeenCalledWith(
        {
          url: "chrome-extension://test/options.html#pane-settings?focus=token",
        },
        expect.any(Function)
      );

      const popupResult = await runtime.openOptionsPane("pane-actions");
      expect(Result.isSuccess(popupResult)).toBe(true);
      expect(chromeStub.runtime.getURL).toHaveBeenCalledWith(
        "popup.html#pane-actions"
      );
    });

    it("opens the form editor on Options at the content section named in the hash", async () => {
      const formId = "b7c65d60-0c76-4482-b715-2a42e98070fe";
      const result = await createPopupRuntime().openOptionsPane("pane-notion", {
        focus: "notion-edit-form",
        formId,
        section: "content",
        surface: "options",
      });
      expect(Result.isSuccess(result)).toBe(true);
      expect(chromeStub.tabs.create).toHaveBeenCalledWith(
        {
          url: `chrome-extension://test/options.html#pane-notion?focus=notion-edit-form&form=${formId}&section=content`,
        },
        expect.any(Function)
      );
    });

    it("uses an explicit surface only when that surface can render the pane", async () => {
      const runtime = createPopupRuntime();
      await runtime.openOptionsPane("pane-actions", { surface: "options" });
      await runtime.openOptionsPane("pane-settings", { surface: "popup" });

      expect(chromeStub.runtime.getURL).toHaveBeenNthCalledWith(
        1,
        "popup.html#pane-actions"
      );
      expect(chromeStub.runtime.getURL).toHaveBeenNthCalledWith(
        2,
        "options.html#pane-settings"
      );
    });

    it("queries search result tabs and picks the most recently accessed one", async () => {
      chromeStub.tabs.query.mockImplementation(
        (_queryInfo: unknown, callback?: (tabs: unknown[]) => void) => {
          chromeStub.runtime.lastError = null;
          callback?.([
            { id: 11, lastAccessed: 100 },
            { id: 12, lastAccessed: 300 },
            { id: 13, lastAccessed: 200 },
          ]);
        }
      );

      const runtime = createPopupRuntime();
      const result = await runtime.getSearchResultTabId();

      expect(chromeStub.tabs.query).toHaveBeenCalledWith(
        {
          url: ["*://www.google.com/search*", "*://www.google.co.jp/search*"],
        },
        expect.any(Function)
      );
      expect(Result.isSuccess(result)).toBe(true);
      if (Result.isSuccess(result)) {
        expect(result.value).toBe(12);
      }
    });

    it("falls back to the first search result tab when lastAccessed is missing", async () => {
      chromeStub.tabs.query.mockImplementation(
        (_queryInfo: unknown, callback?: (tabs: unknown[]) => void) => {
          chromeStub.runtime.lastError = null;
          callback?.([{ id: 21 }, { id: 22 }]);
        }
      );

      const runtime = createPopupRuntime();
      const result = await runtime.getSearchResultTabId();

      expect(Result.isSuccess(result)).toBe(true);
      if (Result.isSuccess(result)) {
        expect(result.value).toBe(21);
      }
    });

    it("returns null when no search result tab is open", async () => {
      const runtime = createPopupRuntime();
      const result = await runtime.getSearchResultTabId();

      expect(Result.isSuccess(result)).toBe(true);
      if (Result.isSuccess(result)) {
        expect(result.value).toBeNull();
      }
    });

    it("returns a failure when the search result tab query reports lastError", async () => {
      chromeStub.tabs.query.mockImplementation(
        (_queryInfo: unknown, callback?: (tabs: unknown[]) => void) => {
          chromeStub.runtime.lastError = { message: "query failed" };
          callback?.([]);
        }
      );

      const runtime = createPopupRuntime();
      const result = await runtime.getSearchResultTabId();

      expect(Result.isFailure(result)).toBe(true);
      if (Result.isFailure(result)) {
        expect(result.error).toBe("query failed");
      }
    });

    it.each([
      "chrome-extension://test/options.html",
      "chrome-extension://test/options.html#pane-actions",
      "chrome-extension://another-extension/index.html",
      "chrome://settings",
      "about:blank",
      undefined,
    ])(
      "does not substitute a recent Web tab for an unsupported page (%s)",
      async (url) => {
        chromeStub.tabs.query.mockImplementation(
          (
            queryInfo: { active?: boolean },
            callback?: (tabs: unknown[]) => void
          ) => {
            chromeStub.runtime.lastError = null;
            if (queryInfo.active) {
              callback?.([
                {
                  id: 1,
                  title: "設定",
                  url,
                },
              ]);
              return;
            }
            callback?.([
              { id: 1, url },
              {
                id: 2,
                lastAccessed: 100,
                title: "old",
                url: "https://example.com/old",
              },
              {
                id: 3,
                lastAccessed: 300,
                title: "recent",
                url: "https://example.com/recent",
              },
            ]);
          }
        );

        const runtime = createPopupRuntime();
        expect(await runtime.getActiveTab()).toEqual(Result.succeed({ id: 1 }));
        expect(chromeStub.tabs.query).toHaveBeenCalledTimes(1);
        expect(await runtime.getActiveTabId()).toEqual(Result.succeed(null));
        expect(Result.isFailure(await runtime.reloadTab(3))).toBe(true);
        expect(chromeStub.tabs.query).toHaveBeenCalledTimes(3);
        expect(chromeStub.tabs.query).not.toHaveBeenCalledWith(
          { currentWindow: true },
          expect.any(Function)
        );
        expect(chromeStub.tabs.reload).not.toHaveBeenCalled();
      }
    );

    it.each([
      {
        expected: { id: 3, title: "recent", url: "https://example.com/recent" },
        recent: {
          id: 3,
          lastAccessed: 300,
          title: "recent",
          url: "https://example.com/recent",
        },
      },
      { expected: null, recent: { id: 3, lastAccessed: 300 } },
    ])(
      "selects the newest Web tab in the Options window without skipping a tab whose URL is hidden",
      async ({ recent, expected }) => {
        chromeStub.tabs.getCurrent.mockResolvedValue({ id: 1, windowId: 19 });
        chromeStub.tabs.query.mockResolvedValue([
          { id: 1, lastAccessed: 400 },
          {
            id: 2,
            lastAccessed: 100,
            title: "old",
            url: "https://example.com/old",
          },
          recent,
        ]);

        expect(await createPopupRuntime().getRecentWebTab()).toEqual(
          Result.succeed(expected)
        );
        expect(chromeStub.tabs.query).toHaveBeenCalledWith({ windowId: 19 });
      }
    );

    it.each(["https://example.com/", "file:///Users/test/file.html"])(
      "keeps the current tab available while a committed page is loading (%s)",
      async (url) => {
        chromeStub.tabs.query.mockImplementation(
          (_queryInfo: unknown, callback?: (tabs: unknown[]) => void) => {
            callback?.([{ id: 7, status: "loading", url }]);
          }
        );
        const runtime = createPopupRuntime();

        expect(await runtime.getActiveTab()).toEqual(
          Result.succeed({ id: 7, loading: true, title: undefined, url })
        );
        expect(await runtime.getActiveTabId()).toEqual(Result.succeed(7));
      }
    );

    it("refuses to reload a tab that is no longer active", async () => {
      chromeStub.tabs.query.mockImplementation(
        (_queryInfo: unknown, callback?: (tabs: unknown[]) => void) => {
          callback?.([{ id: 2, url: "https://example.com/second" }]);
        }
      );

      expect(Result.isFailure(await createPopupRuntime().reloadTab(1))).toBe(
        true
      );
      expect(chromeStub.tabs.reload).not.toHaveBeenCalled();
    });

    it("blocks actions that require a committed tab during navigation", async () => {
      chromeStub.tabs.query.mockImplementation(
        (_queryInfo: unknown, callback?: (tabs: unknown[]) => void) => {
          callback?.([
            {
              id: 7,
              pendingUrl: "https://example.com/next",
              url: "https://example.com/",
            },
          ]);
        }
      );

      const runtime = createPopupRuntime();
      const wait = Result.fail(
        "ページの読み込みが終わってから、もう一度実行してください。"
      );
      expect(await runtime.getActiveTabId()).toEqual(wait);
      expect(await runtime.reloadTab(7)).toEqual(wait);
      expect(chromeStub.tabs.reload).not.toHaveBeenCalled();
    });

    it("keeps the active tab when it is already a web page", async () => {
      chromeStub.tabs.query.mockImplementation(
        (_queryInfo: unknown, callback?: (tabs: unknown[]) => void) => {
          chromeStub.runtime.lastError = null;
          callback?.([
            { id: 7, title: "page", url: "https://example.com/page" },
          ]);
        }
      );

      const runtime = createPopupRuntime();
      const result = await runtime.getActiveTab();

      expect(chromeStub.tabs.query).toHaveBeenCalledTimes(1);
      expect(Result.isSuccess(result)).toBe(true);
      if (Result.isSuccess(result)) {
        expect(result.value).toEqual({
          id: 7,
          title: "page",
          url: "https://example.com/page",
        });
      }
    });

    it("reads the clip target by its tab id", async () => {
      chromeStub.tabs.get.mockImplementation(async (tabId: number) => ({
        id: tabId,
        title: "Launched",
        url: "https://example.com/launched",
      }));
      const runtime = createPopupRuntime();

      expect(await runtime.getTab(42)).toEqual(
        Result.succeed({
          id: 42,
          title: "Launched",
          url: "https://example.com/launched",
        })
      );
    });

    it("marks a tab that is still loading", async () => {
      chromeStub.tabs.get.mockImplementation(async (tabId: number) => ({
        id: tabId,
        status: "loading",
        title: "https://example.com/slow",
        url: "https://example.com/slow",
      }));
      const result = await createPopupRuntime().getTab(42);

      expect(result).toEqual(
        Result.succeed({
          id: 42,
          loading: true,
          title: "https://example.com/slow",
          url: "https://example.com/slow",
        })
      );
    });

    it("does not mark a tab that finished loading", async () => {
      chromeStub.tabs.get.mockImplementation(async (tabId: number) => ({
        id: tabId,
        status: "complete",
        title: "Slow",
        url: "https://example.com/slow",
      }));
      const result = await createPopupRuntime().getTab(42);

      expect(Result.isSuccess(result)).toBe(true);
      if (Result.isSuccess(result)) {
        expect(result.value).not.toHaveProperty("loading");
      }
    });

    it("returns a failure when the clip target tab is gone", async () => {
      const runtime = createPopupRuntime();

      expect(await runtime.getTab(42)).toEqual(
        Result.fail("No tab with id: 42")
      );
    });

    it("returns a failure when Chrome storage set reports lastError", async () => {
      chromeStub.storage.local.set.mockImplementation(
        (_items: unknown, callback?: () => void) => {
          chromeStub.runtime.lastError = { message: "set failed" };
          callback?.();
        }
      );
      const result = await createPopupRuntime().storageLocalSet({
        openaiApiToken: "test",
      });
      expect(Result.isFailure(result)).toBe(true);
      if (Result.isFailure(result)) {
        expect(result.error).toBe("set failed");
      }
    });

    it("reports successful Chrome storage set and remove", async () => {
      const runtime = createPopupRuntime();
      expect(
        Result.isSuccess(
          await runtime.storageLocalSet({ openaiApiToken: "test" })
        )
      ).toBe(true);
      expect(
        Result.isSuccess(await runtime.storageLocalRemove("openaiApiToken"))
      ).toBe(true);
    });

    it("returns a failure when Chrome storage remove reports lastError", async () => {
      chromeStub.storage.local.remove.mockImplementation(
        (_keys: unknown, callback?: () => void) => {
          chromeStub.runtime.lastError = { message: "remove failed" };
          callback?.();
        }
      );

      const runtime = createPopupRuntime();
      const result = await runtime.storageLocalRemove("openaiApiToken");

      expect(Result.isFailure(result)).toBe(true);
      if (Result.isFailure(result)) {
        expect(result.error).toBe("remove failed");
      }
    });

    describe("watchNotionTab", () => {
      const tab = { id: 10, url: "https://news.example.com/article" };

      function createTabEvent<Args extends unknown[]>() {
        const listeners = new Set<(...args: Args) => void>();
        return {
          addListener: vi.fn((listener: (...args: Args) => void) => {
            listeners.add(listener);
          }),
          emit: (...args: Args) => {
            for (const listener of [...listeners]) {
              listener(...args);
            }
          },
          listenerCount: () => listeners.size,
          removeListener: vi.fn((listener: (...args: Args) => void) => {
            listeners.delete(listener);
          }),
        };
      }

      function watchWithTabEvents(
        getCurrent?: () => Promise<{ status?: string }>
      ) {
        const onUpdated =
          createTabEvent<[number, { url?: string; status?: string }]>();
        const onRemoved = createTabEvent<[number]>();
        const onReplaced = createTabEvent<[number, number]>();
        vi.stubGlobal("chrome", {
          ...chromeStub,
          tabs: {
            ...chromeStub.tabs,
            ...(getCurrent && { get: vi.fn(getCurrent) }),
            onRemoved,
            onReplaced,
            onUpdated,
          },
        });
        const watch = createPopupRuntime().watchNotionTab(tab);
        return { onRemoved, onReplaced, onUpdated, watch };
      }

      function trackSettled(settled: () => Promise<void>) {
        const state = { done: false };
        settled().then(() => {
          state.done = true;
        });
        return state;
      }

      async function drainMicrotasks() {
        await Array.from({ length: 10 }).reduce<Promise<void>>(
          (previous) => previous.then(() => undefined),
          Promise.resolve()
        );
      }

      const completeTab = async () => ({ status: "complete" });
      const loadingTab = async () => ({ status: "loading" });

      it("settles without waiting when the tab has finished loading", async () => {
        const { watch } = watchWithTabEvents(completeTab);

        const settled = trackSettled(watch.settled);
        await drainMicrotasks();

        expect(settled.done).toBe(true);
        expect(watch.reloads()).toBe(0);
      });

      it("waits for a tab that was already loading when the watch started", async () => {
        const { onUpdated, watch } = watchWithTabEvents(loadingTab);

        const settled = trackSettled(watch.settled);
        await drainMicrotasks();
        expect(settled.done).toBe(false);

        onUpdated.emit(tab.id, { status: "complete" });
        await drainMicrotasks();

        expect(settled.done).toBe(true);
        expect(watch.reloads()).toBeGreaterThan(0);
      });

      it("waits again when the tab starts loading after the watch started", async () => {
        const { onUpdated, watch } = watchWithTabEvents(completeTab);
        const first = trackSettled(watch.settled);
        await drainMicrotasks();
        expect(first.done).toBe(true);

        onUpdated.emit(tab.id, { status: "loading" });
        const second = trackSettled(watch.settled);
        await drainMicrotasks();
        expect(second.done).toBe(false);

        onUpdated.emit(tab.id, { status: "complete" });
        await drainMicrotasks();

        expect(second.done).toBe(true);
      });

      it.each([
        [
          "the tab is closed",
          ({ onRemoved }: ReturnType<typeof watchWithTabEvents>) =>
            onRemoved.emit(tab.id),
        ],
        [
          "the tab is replaced",
          ({ onReplaced }: ReturnType<typeof watchWithTabEvents>) =>
            onReplaced.emit(99, tab.id),
        ],
        [
          "the tab navigates to another URL",
          ({ onUpdated }: ReturnType<typeof watchWithTabEvents>) =>
            onUpdated.emit(tab.id, { url: "https://news.example.com/other" }),
        ],
        [
          "the watch is stopped",
          ({ watch }: ReturnType<typeof watchWithTabEvents>) => watch.stop(),
        ],
      ])("stops waiting for the load when %s", async (_name, interrupt) => {
        const events = watchWithTabEvents(loadingTab);
        const settled = trackSettled(events.watch.settled);
        await drainMicrotasks();
        expect(settled.done).toBe(false);

        interrupt(events);
        await drainMicrotasks();

        expect(settled.done).toBe(true);
      });

      it("stops waiting after the load wait limit and does not wait again", async () => {
        vi.useFakeTimers();
        try {
          const { watch } = watchWithTabEvents(loadingTab);
          const first = trackSettled(watch.settled);
          await drainMicrotasks();

          vi.advanceTimersByTime(NOTION_TAB_LOAD_WAIT_MS - 1);
          await drainMicrotasks();
          expect(first.done).toBe(false);

          vi.advanceTimersByTime(1);
          await drainMicrotasks();
          expect(first.done).toBe(true);

          const second = trackSettled(watch.settled);
          await drainMicrotasks();
          expect(second.done).toBe(true);
        } finally {
          vi.useRealTimers();
        }
      });

      it("reports the wait limit only after the limit has passed", async () => {
        vi.useFakeTimers();
        try {
          const { watch } = watchWithTabEvents(completeTab);
          const expired = trackSettled(watch.expired);

          await vi.advanceTimersByTimeAsync(NOTION_TAB_LOAD_WAIT_MS - 1);
          expect(expired.done).toBe(false);

          await vi.advanceTimersByTimeAsync(1);
          expect(expired.done).toBe(true);
        } finally {
          vi.useRealTimers();
        }
      });

      it("shares one wait limit between waiting for the load and the limit", async () => {
        vi.useFakeTimers();
        try {
          const waited = 7000;
          const { watch } = watchWithTabEvents(loadingTab);
          const settled = trackSettled(watch.settled);
          await vi.advanceTimersByTimeAsync(waited);
          const expired = trackSettled(watch.expired);

          await vi.advanceTimersByTimeAsync(
            NOTION_TAB_LOAD_WAIT_MS - waited - 1
          );
          expect(settled.done).toBe(false);
          expect(expired.done).toBe(false);

          await vi.advanceTimersByTimeAsync(1);
          expect(settled.done).toBe(true);
          expect(expired.done).toBe(true);
        } finally {
          vi.useRealTimers();
        }
      });

      it("does not start the wait limit for a tab that is not loading", async () => {
        vi.useFakeTimers();
        try {
          const { watch } = watchWithTabEvents(completeTab);
          const settled = trackSettled(watch.settled);
          await drainMicrotasks();
          expect(settled.done).toBe(true);

          await vi.advanceTimersByTimeAsync(NOTION_TAB_LOAD_WAIT_MS);
          const expired = trackSettled(watch.expired);
          await vi.advanceTimersByTimeAsync(NOTION_TAB_LOAD_WAIT_MS - 1);
          expect(expired.done).toBe(false);

          await vi.advanceTimersByTimeAsync(1);
          expect(expired.done).toBe(true);
        } finally {
          vi.useRealTimers();
        }
      });

      it("stops waiting when the tab reports it is no longer loading without a notification", async () => {
        vi.useFakeTimers();
        try {
          let status = "loading";
          const { watch } = watchWithTabEvents(async () => ({ status }));
          const settled = trackSettled(watch.settled);
          await drainMicrotasks();
          expect(settled.done).toBe(false);

          status = "complete";
          await vi.advanceTimersByTimeAsync(NOTION_TAB_LOAD_POLL_MS);

          expect(settled.done).toBe(true);
        } finally {
          vi.useRealTimers();
        }
      });

      it("stops waiting when the tab status becomes something other than loading", async () => {
        const { onUpdated, watch } = watchWithTabEvents(loadingTab);
        const settled = trackSettled(watch.settled);
        await drainMicrotasks();
        expect(settled.done).toBe(false);

        onUpdated.emit(tab.id, { status: "unloaded" });
        await drainMicrotasks();

        expect(settled.done).toBe(true);
      });

      it("prefers a loading notification that arrives while the tab status is being read again", async () => {
        vi.useFakeTimers();
        try {
          let answer: (current: { status?: string }) => void = () => undefined;
          const getCurrent = vi
            .fn<() => Promise<{ status?: string }>>()
            .mockResolvedValueOnce({ status: "loading" })
            .mockImplementationOnce(
              () =>
                new Promise((resolve) => {
                  answer = resolve;
                })
            );
          const { onUpdated, watch } = watchWithTabEvents(getCurrent);
          const settled = trackSettled(watch.settled);
          await vi.advanceTimersByTimeAsync(NOTION_TAB_LOAD_POLL_MS);

          onUpdated.emit(tab.id, { status: "loading" });
          answer({ status: "complete" });
          await drainMicrotasks();
          expect(settled.done).toBe(false);

          onUpdated.emit(tab.id, { status: "complete" });
          await drainMicrotasks();
          expect(settled.done).toBe(true);
        } finally {
          vi.useRealTimers();
        }
      });

      it("does not read the tab status again after it is stopped", async () => {
        vi.useFakeTimers();
        try {
          const getCurrent = vi
            .fn<() => Promise<{ status?: string }>>()
            .mockResolvedValue({ status: "loading" });
          const { watch } = watchWithTabEvents(getCurrent);
          trackSettled(watch.settled);
          await vi.advanceTimersByTimeAsync(NOTION_TAB_LOAD_POLL_MS);

          watch.stop();
          const readsAtStop = getCurrent.mock.calls.length;
          await vi.advanceTimersByTimeAsync(NOTION_TAB_LOAD_WAIT_MS);

          expect(getCurrent).toHaveBeenCalledTimes(readsAtStop);
        } finally {
          vi.useRealTimers();
        }
      });

      it("treats a tab it cannot read as not loading", async () => {
        const { watch } = watchWithTabEvents(() =>
          Promise.reject(new Error("No tab with id: 10"))
        );

        const settled = trackSettled(watch.settled);
        await drainMicrotasks();

        expect(settled.done).toBe(true);
        expect(watch.changed()).toBe(false);
        expect(watch.reloads()).toBe(0);
      });

      it("prefers a status notification that arrives before the first read answers", async () => {
        let answer: (current: { status?: string }) => void = () => undefined;
        const { onUpdated, watch } = watchWithTabEvents(
          () =>
            new Promise((resolve) => {
              answer = resolve;
            })
        );

        onUpdated.emit(tab.id, { status: "loading" });
        answer({ status: "complete" });
        const settled = trackSettled(watch.settled);
        await drainMicrotasks();
        expect(settled.done).toBe(false);

        onUpdated.emit(tab.id, { status: "complete" });
        await drainMicrotasks();

        expect(settled.done).toBe(true);
      });

      it("counts a load that finished before a stale first read answers without waiting for it", async () => {
        let answer: (current: { status?: string }) => void = () => undefined;
        const { onUpdated, watch } = watchWithTabEvents(
          () =>
            new Promise((resolve) => {
              answer = resolve;
            })
        );

        onUpdated.emit(tab.id, { status: "complete" });
        answer({ status: "loading" });
        const settled = trackSettled(watch.settled);
        await drainMicrotasks();

        expect(settled.done).toBe(true);
        expect(watch.reloads()).toBeGreaterThan(0);
      });

      it("keeps a loading notification when the first read fails afterwards", async () => {
        let fail: (reason: Error) => void = () => undefined;
        const { onUpdated, watch } = watchWithTabEvents(
          () =>
            new Promise((_resolve, reject) => {
              fail = reject;
            })
        );

        onUpdated.emit(tab.id, { status: "loading" });
        fail(new Error("No tab with id: 10"));
        const settled = trackSettled(watch.settled);
        await drainMicrotasks();
        expect(settled.done).toBe(false);

        onUpdated.emit(tab.id, { status: "complete" });
        await drainMicrotasks();

        expect(settled.done).toBe(true);
      });

      it("keeps the target when the same URL reloads", () => {
        const { onUpdated, watch } = watchWithTabEvents();

        onUpdated.emit(tab.id, { status: "loading" });
        onUpdated.emit(tab.id, { url: tab.url });
        onUpdated.emit(tab.id, { status: "complete" });

        expect(watch.changed()).toBe(false);
        expect(watch.reloads()).toBe(1);
      });

      it("counts every loading notification as a reload", () => {
        const { onUpdated, watch } = watchWithTabEvents();

        onUpdated.emit(tab.id, { status: "loading" });
        onUpdated.emit(tab.id, { status: "complete" });
        onUpdated.emit(tab.id, { status: "loading" });

        expect(watch.reloads()).toBe(2);
        expect(watch.changed()).toBe(false);
      });

      it("reports a change when the tab navigates to another URL", () => {
        const { onUpdated, watch } = watchWithTabEvents();

        onUpdated.emit(tab.id, { url: "https://news.example.com/other" });

        expect(watch.changed()).toBe(true);
      });

      it("recovers when the tab returns to the recorded URL", () => {
        const { onUpdated, watch } = watchWithTabEvents();

        onUpdated.emit(tab.id, { url: "https://news.example.com/other" });
        onUpdated.emit(tab.id, { url: tab.url });

        expect(watch.changed()).toBe(false);
      });

      it("reports a change when the tab is closed", () => {
        const { onRemoved, watch } = watchWithTabEvents();

        onRemoved.emit(tab.id);

        expect(watch.changed()).toBe(true);
      });

      it("reports a change when the tab is replaced", () => {
        const { onReplaced, watch } = watchWithTabEvents();

        onReplaced.emit(99, tab.id);

        expect(watch.changed()).toBe(true);
      });

      it("ignores notifications for other tabs", () => {
        const { onRemoved, onReplaced, onUpdated, watch } =
          watchWithTabEvents();

        onUpdated.emit(11, { url: "https://news.example.com/other" });
        onUpdated.emit(11, { status: "loading" });
        onRemoved.emit(11);
        onReplaced.emit(tab.id, 11);

        expect(watch.changed()).toBe(false);
        expect(watch.reloads()).toBe(0);
      });

      it("removes its listeners when stopped", () => {
        const { onRemoved, onReplaced, onUpdated, watch } =
          watchWithTabEvents();

        watch.stop();

        expect(onUpdated.listenerCount()).toBe(0);
        expect(onRemoved.listenerCount()).toBe(0);
        expect(onReplaced.listenerCount()).toBe(0);
      });
    });
  });
});
