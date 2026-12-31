import { Result } from "@praha/byethrow";
import type { JSDOM } from "jsdom";
import QRCode from "qrcode";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vite-plus/test";
import { CreateLinkPane } from "@/popup/panes/CreateLinkPane";
import type { PopupRuntime } from "@/popup/runtime";
import { flush } from "../helpers/async";
import { inputValue, selectBaseUiOption } from "../helpers/forms";
import {
  createPopupChromeStub,
  type PopupChromeStub,
} from "../helpers/popupChromeStub";
import { createPopupDom } from "../helpers/popupDom";
import {
  cleanupPopupTestHooks,
  registerPopupTestHooks,
} from "../helpers/popupTestHooks";

(
  globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("qrcode", () => ({ default: { toCanvas: vi.fn(async () => {}) } }));

describe("popup create link pane", () => {
  let dom: JSDOM;
  let chromeStub: PopupChromeStub;
  const writeText = vi.fn(async () => undefined);

  beforeEach(() => {
    vi.resetModules();
    writeText.mockReset();

    dom = createPopupDom("chrome-extension://test/popup.html#pane-create-link");
    chromeStub = createPopupChromeStub();

    chromeStub.tabs.query.mockImplementation(
      (_queryInfo: unknown, callback: (tabs: unknown[]) => void) => {
        chromeStub.runtime.lastError = null;
        callback([
          {
            id: 1,
            title: "Example Title",
            url: "https://example.com/path?q=1",
          },
        ]);
      }
    );

    vi.stubGlobal("window", dom.window);
    vi.stubGlobal("document", dom.window.document);
    vi.stubGlobal("navigator", dom.window.navigator);
    vi.stubGlobal("chrome", chromeStub);
    registerPopupTestHooks();

    Object.defineProperty(dom.window.navigator, "clipboard", {
      configurable: true,
      value: {
        writeText,
      },
    });
  });

  async function mountPopup(): Promise<void> {
    await act(async () => {
      await import("@/popup.ts");
      await flush(dom.window);
    });
  }

  afterEach(async () => {
    await act(async () => {
      cleanupPopupTestHooks();
      await flush(dom.window);
    });
    vi.unstubAllGlobals();
  });

  it("loads active tab title/url, formats markdown, and copies to clipboard", async () => {
    await mountPopup();
    expect(dom.window.document.body.textContent).toContain("リンク作成");
    expect(dom.window.document.body.textContent).toContain(
      "現在のタブの URL を選んだ形式でコピーできます（タイトルと URL は編集できます）。"
    );
    expect(dom.window.document.body.textContent).toContain("プレビュー");

    const titleInput = dom.window.document.querySelector<HTMLInputElement>(
      '[data-testid="create-link-title"]'
    );
    const urlInput = dom.window.document.querySelector<HTMLInputElement>(
      '[data-testid="create-link-url"]'
    );
    const output = dom.window.document.querySelector<HTMLTextAreaElement>(
      '[data-testid="create-link-output"]'
    );
    expect(titleInput?.value).toBe("Example Title");
    expect(urlInput?.value).toBe("https://example.com/path?q=1");
    expect(output?.value).toBe(
      "[Example Title](<https://example.com/path?q=1>)"
    );

    const formatButton = dom.window.document.querySelector<HTMLButtonElement>(
      '[data-testid="create-link-format"]'
    );
    expect(formatButton?.textContent).toContain("Markdown");

    const copyButton = dom.window.document.querySelector<HTMLButtonElement>(
      '[data-testid="create-link-copy"]'
    );
    await act(async () => {
      copyButton?.click();
      await flush(dom.window);
    });

    const clipboard = dom.window.navigator.clipboard as unknown as {
      writeText: ReturnType<typeof vi.fn>;
    };
    expect(clipboard.writeText).toHaveBeenCalledWith(
      "[Example Title](<https://example.com/path?q=1>)"
    );
    expect(dom.window.document.body.textContent).toContain("コピーしました");
  });

  it("creates a link and QR code from manual input on an unsupported page", async () => {
    chromeStub.tabs.query.mockImplementation(
      (
        queryInfo: { active?: boolean },
        callback: (tabs: unknown[]) => void
      ) => {
        callback(
          queryInfo.active
            ? [{ id: 1, url: "chrome://settings" }]
            : [
                {
                  id: 2,
                  title: "Recent article",
                  url: "https://recent.example/",
                },
              ]
        );
      }
    );

    await mountPopup();

    const doc = dom.window.document;
    const title = doc.querySelector<HTMLInputElement>(
      '[data-testid="create-link-title"]'
    );
    const url = doc.querySelector<HTMLInputElement>(
      '[data-testid="create-link-url"]'
    );
    const copy = doc.querySelector<HTMLButtonElement>(
      '[data-testid="create-link-copy"]'
    );
    const qr = doc.querySelector<HTMLButtonElement>(
      '[data-testid="create-link-qr"]'
    );
    if (!(title && url && copy && qr)) {
      throw new Error("Missing the link form");
    }
    expect(doc.body.textContent).toContain(
      "このタブはリンク情報の自動取得に対応していません。"
    );
    expect(
      doc.querySelector('[data-testid="create-link-retry"]')
    ).not.toBeNull();
    expect(title.value).toBe("");
    expect(url.value).toBe("");
    await act(async () => {
      inputValue(dom.window, title, "Manual link");
      inputValue(dom.window, url, "https://manual.example/");
      await flush(dom.window);
    });
    await act(async () => {
      copy.click();
      qr.click();
      await flush(dom.window);
    });
    expect(dom.window.navigator.clipboard.writeText).toHaveBeenCalledWith(
      "[Manual link](<https://manual.example/>)"
    );
    expect(QRCode.toCanvas).toHaveBeenCalledWith(
      doc.querySelector("canvas"),
      "https://manual.example/",
      expect.any(Object)
    );
  });

  it.each([
    {
      edited: "Edited title",
      expectedTitle: "Edited title",
      field: "title",
      when: "before",
    },
    {
      edited: "https://edited.example/",
      expectedTitle: "",
      field: "url",
      when: "before",
    },
    {
      edited: "Edited title",
      expectedTitle: "Edited title",
      field: "title",
      when: "during",
    },
    {
      edited: "https://edited.example/",
      expectedTitle: "",
      field: "url",
      when: "during",
    },
    {
      edited: "https://tab.example/",
      expectedTitle: "Tab title",
      field: "url",
      when: "before",
    },
    { edited: "", expectedTitle: "Tab title", field: null, when: "none" },
  ])(
    "fills untouched link fields for the matching page ($field: '$edited', $when retry)",
    async ({ field, edited, when, expectedTitle }) => {
      let reply: ((tabs: unknown[]) => void) | undefined;
      chromeStub.tabs.query
        .mockImplementationOnce(
          (_query: unknown, callback: (tabs: unknown[]) => void) => {
            chromeStub.runtime.lastError = { message: "Tab lookup failed" };
            callback([]);
          }
        )
        .mockImplementationOnce(
          (_query: unknown, callback: (tabs: unknown[]) => void) => {
            chromeStub.runtime.lastError = null;
            reply = callback;
          }
        );
      await mountPopup();

      const doc = dom.window.document;
      const title = doc.querySelector<HTMLInputElement>(
        '[data-testid="create-link-title"]'
      );
      const url = doc.querySelector<HTMLInputElement>(
        '[data-testid="create-link-url"]'
      );
      const retry = doc.querySelector<HTMLButtonElement>(
        '[data-testid="create-link-retry"]'
      );
      if (!(title && url && retry)) {
        throw new Error("Missing the link form");
      }
      expect(doc.body.textContent).toContain(
        "現在のタブの情報を取得できませんでした。"
      );
      await act(async () => {
        if (field && when === "before") {
          inputValue(dom.window, field === "title" ? title : url, edited);
        }
        retry.click();
        await flush(dom.window);
      });
      expect(doc.body.textContent).toContain(
        "現在のタブの情報を確認しています…"
      );
      expect(reply).toBeDefined();
      await act(async () => {
        if (field && when === "during") {
          inputValue(dom.window, field === "title" ? title : url, edited);
        }
        reply?.([{ id: 1, title: "Tab title", url: "https://tab.example/" }]);
        await flush(dom.window);
      });

      expect(title.value).toBe(expectedTitle);
      expect(url.value).toBe(field === "url" ? edited : "https://tab.example/");
      expect(doc.querySelector('[data-testid="create-link-retry"]')).toBeNull();
      if (field === "url") {
        const copy = doc.querySelector<HTMLButtonElement>(
          '[data-testid="create-link-copy"]'
        );
        await act(async () => {
          copy?.click();
          await flush(dom.window);
        });
        expect(dom.window.navigator.clipboard.writeText).toHaveBeenCalledWith(
          expectedTitle ? `[${expectedTitle}](<${edited}>)` : `<${edited}>`
        );
      }
    }
  );

  it.each([
    {
      reason: "ページの読み込みが終わってから、もう一度実行してください。",
      status: "a navigating tab",
      tab: {
        id: 1,
        pendingUrl: "https://next.example/",
        url: "https://previous.example/",
      },
    },
    {
      reason: "このタブはリンク情報の自動取得に対応していません。",
      status: "an unsupported tab",
      tab: { id: 1, url: "chrome://settings" },
    },
  ])(
    "keeps a manually entered link when retry finds $status",
    async ({ reason, tab }) => {
      chromeStub.tabs.query
        .mockImplementationOnce(
          (_query: unknown, callback: (tabs: unknown[]) => void) => {
            chromeStub.runtime.lastError = { message: "Tab lookup failed" };
            callback([]);
          }
        )
        .mockImplementationOnce(
          (_query: unknown, callback: (tabs: unknown[]) => void) => {
            chromeStub.runtime.lastError = null;
            callback([tab]);
          }
        );
      await mountPopup();

      const doc = dom.window.document;
      const url = doc.querySelector<HTMLInputElement>(
        '[data-testid="create-link-url"]'
      );
      const retry = doc.querySelector<HTMLButtonElement>(
        '[data-testid="create-link-retry"]'
      );
      const copy = doc.querySelector<HTMLButtonElement>(
        '[data-testid="create-link-copy"]'
      );
      if (!(url && retry && copy)) {
        throw new Error("Missing the link form");
      }
      await act(async () => {
        inputValue(dom.window, url, "https://manual.example/");
        retry.click();
        await flush(dom.window);
      });

      expect(doc.body.contains(url)).toBe(true);
      expect(url.value).toBe("https://manual.example/");
      expect(doc.body.contains(retry)).toBe(true);
      expect(retry.disabled).toBe(false);
      expect(doc.body.textContent).toContain(reason);
      expect(doc.body.contains(copy)).toBe(true);
      await act(async () => {
        copy.click();
        await flush(dom.window);
      });
      expect(dom.window.navigator.clipboard.writeText).toHaveBeenCalledWith(
        "<https://manual.example/>"
      );
    }
  );

  it.each([true, false])(
    "waits for a committed page and preserves focus when retry succeeds (button focused: %s)",
    async (keepRetryFocused) => {
      let reply: ((tabs: unknown[]) => void) | undefined;
      chromeStub.tabs.query
        .mockImplementationOnce(
          (_query: unknown, callback: (tabs: unknown[]) => void) => {
            callback([
              {
                id: 1,
                pendingUrl: "https://next.example/",
                title: "Previous page",
                url: "https://previous.example/",
              },
            ]);
          }
        )
        .mockImplementationOnce(
          (_query: unknown, callback: (tabs: unknown[]) => void) => {
            reply = callback;
          }
        );
      await mountPopup();

      const doc = dom.window.document;
      const titleSelector = '[data-testid="create-link-title"]';
      expect(doc.querySelector<HTMLInputElement>(titleSelector)?.value).toBe(
        ""
      );
      expect(doc.body.textContent).toContain(
        "ページの読み込みが終わってから、もう一度実行してください。"
      );
      const retry = doc.querySelector<HTMLButtonElement>(
        '[data-testid="create-link-retry"]'
      );
      expect(retry).not.toBeNull();
      await act(async () => {
        retry?.focus();
        retry?.click();
        await flush(dom.window);
      });
      expect(doc.querySelector<HTMLInputElement>(titleSelector)?.value).toBe(
        ""
      );
      expect(doc.activeElement).toBe(retry);
      expect(reply).toBeDefined();
      await act(async () => {
        if (!keepRetryFocused) {
          retry?.blur();
        }
        reply?.([{ id: 1, title: "Next page", url: "https://next.example/" }]);
        await flush(dom.window);
      });

      const title = doc.querySelector<HTMLInputElement>(titleSelector);
      expect(title?.value).toBe("Next page");
      expect(doc.querySelector('[data-testid="create-link-retry"]')).toBeNull();
      expect(doc.activeElement).toBe(keepRetryFocused ? title : doc.body);
    }
  );

  it("restores the previous formatted link if saving the new format fails", async () => {
    await mountPopup();
    const doc = dom.window.document;
    const format = doc.querySelector<HTMLElement>(
      '[data-testid="create-link-format"]'
    );
    if (!format) {
      throw new Error("Missing the link format selector");
    }

    chromeStub.storage.sync.set.mockImplementationOnce(
      (_items: unknown, callback: () => void) => {
        chromeStub.runtime.lastError = { message: "Save failed" };
        callback();
        chromeStub.runtime.lastError = null;
      }
    );

    await act(async () => {
      await selectBaseUiOption(dom.window, format, "HTML <a>");
      await flush(dom.window);
    });

    expect(
      doc.querySelector<HTMLTextAreaElement>(
        '[data-testid="create-link-output"]'
      )?.value
    ).toBe("[Example Title](<https://example.com/path?q=1>)");
    expect(doc.querySelector(".mbu-toast-title")?.textContent).toBe(
      "形式の保存に失敗しました"
    );
  });

  it.each([
    { control: "create-link-qr", message: "QRコードの生成に失敗しました" },
    { control: "create-link-copy", message: "コピーに失敗しました" },
  ])("reports a failure from $control", async ({ control, message }) => {
    await mountPopup();
    const failure = new Error("Operation failed");
    if (control === "create-link-qr") {
      vi.mocked(QRCode.toCanvas).mockRejectedValueOnce(failure);
    } else {
      writeText.mockRejectedValueOnce(failure);
    }
    const doc = dom.window.document;
    await act(async () => {
      doc
        .querySelector<HTMLButtonElement>(`[data-testid="${control}"]`)
        ?.click();
      await flush(dom.window);
    });
    expect(doc.querySelector(".mbu-toast-title")?.textContent).toBe(message);
  });

  it("keeps the chosen link format when an older setting arrives", async () => {
    let reply: ((settings: unknown) => void) | undefined;
    chromeStub.storage.sync.get.mockImplementation(
      (keys: string[], callback: (settings: unknown) => void) => {
        if (keys.includes("linkFormat")) {
          reply = callback;
        } else {
          callback({});
        }
      }
    );
    await mountPopup();
    const doc = dom.window.document;
    const format = doc.querySelector<HTMLElement>(
      '[data-testid="create-link-format"]'
    );
    if (!format) {
      throw new Error("Missing the link format selector");
    }

    await act(async () => {
      await selectBaseUiOption(dom.window, format, "HTML <a>");
    });
    expect(chromeStub.storage.sync.set).toHaveBeenCalledWith(
      { linkFormat: "html" },
      expect.any(Function)
    );
    expect(reply).toBeDefined();
    await act(async () => {
      reply?.({ linkFormat: "url" });
      await flush(dom.window);
    });

    expect(
      doc.querySelector<HTMLTextAreaElement>(
        '[data-testid="create-link-output"]'
      )?.value
    ).toBe('<a href="https://example.com/path?q=1">Example Title</a>');
  });

  it.each([
    {
      expectedUrl: "https://example.com/path?q=1",
      pageUrl: "https://example.com/previous",
      url: "https://example.com/path?q=1",
    },
    {
      expectedUrl: "",
      pageUrl: "https://example.com/path?q=1",
      pendingUrl: "https://example.com/next",
      url: "https://example.com/path?q=1",
    },
    {
      expectedUrl: "",
      pageUrl: "https://example.com/path?q=1",
      url: "about:blank",
    },
  ])(
    "clears a copy failure that no longer applies to the current tab ($url, pending: $pendingUrl)",
    async ({ pageUrl, pendingUrl, url, expectedUrl }) => {
      const setBadgeText = vi.fn();
      Object.assign(chromeStub, {
        action: { setBadgeText, setTitle: vi.fn() },
      });
      chromeStub.tabs.query.mockImplementation(
        (_query: unknown, callback: (tabs: unknown[]) => void) => {
          callback([{ id: 1, pendingUrl, url }]);
        }
      );
      chromeStub.storage.local.get.mockImplementation(
        (keys: string[], callback: (items: unknown) => void) => {
          const lastCopyTitleLinkFailure = {
            error: "Permission denied",
            occurredAt: Date.now(),
            pageTitle: "Previous article",
            pageUrl,
            tabId: 1,
            text: "Previous article",
          };
          callback(
            keys.includes("lastCopyTitleLinkFailure")
              ? { lastCopyTitleLinkFailure }
              : {}
          );
        }
      );

      await mountPopup();

      expect(chromeStub.storage.local.remove).toHaveBeenCalledWith(
        "lastCopyTitleLinkFailure",
        expect.any(Function)
      );
      expect(setBadgeText).toHaveBeenCalledWith({ tabId: 1, text: "" });
      const urlInput = dom.window.document.querySelector<HTMLInputElement>(
        '[data-testid="create-link-url"]'
      );
      expect(urlInput?.value).toBe(expectedUrl);
      expect(dom.window.document.body.textContent).not.toContain(
        "自動コピーできませんでした"
      );
    }
  );

  it("uses initial link and format instead of active tab and stored format", async () => {
    const container = dom.window.document.createElement("div");
    dom.window.document.body.append(container);
    const root = createRoot(container);

    const getActiveTab = vi.fn<PopupRuntime["getActiveTab"]>(async () =>
      Result.succeed({
        id: 2,
        title: "Active Title",
        url: "https://active.example/",
      })
    );
    const runtime: PopupRuntime = {
      diagnoseFocusOverride: async () =>
        Result.succeed({
          hasFocus: true,
          hidden: false,
          markerPresent: false,
          visibilityState: "visible",
        }),
      getActiveTab,
      getActiveTabId: async () => Result.succeed(2),
      getSearchResultTabId: async () => Result.succeed(null),
      isExtensionPage: true,
      matchesFocusOverridePatterns: () => false,
      openUrl: () => {},
      reloadTab: async () => Result.succeed(),
      sendMessageToBackground: async () => Result.succeed({}),
      sendMessageToTab: async () => Result.succeed({}),
      storageLocalGet: async () => Result.succeed({}),
      storageLocalRemove: async () => Result.succeed(),
      storageLocalSet: async () => Result.succeed(),
      storageSyncGet: async () => Result.succeed({ linkFormat: "html" }),
      storageSyncSet: async () => Result.succeed(),
    };

    await act(async () => {
      root.render(
        createElement(CreateLinkPane, {
          initialFormat: "url",
          initialLink: {
            title: "Initial Title",
            url: "https://initial.example/",
          },
          notify: { error: vi.fn(), info: vi.fn(), success: vi.fn() },
          runtime,
        })
      );
      await flush(dom.window);
    });

    const titleInput = container.querySelector<HTMLInputElement>(
      '[data-testid="create-link-title"]'
    );
    const urlInput = container.querySelector<HTMLInputElement>(
      '[data-testid="create-link-url"]'
    );
    const output = container.querySelector<HTMLTextAreaElement>(
      '[data-testid="create-link-output"]'
    );

    expect(getActiveTab).not.toHaveBeenCalled();
    expect(titleInput?.value).toBe("Initial Title");
    expect(urlInput?.value).toBe("https://initial.example/");
    expect(output?.value).toBe("https://initial.example/");

    await act(async () => {
      root.unmount();
      await flush(dom.window);
    });
  });
});
