import type { JSDOM } from "jsdom";
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { flush } from "../helpers/async";
import { inputValue } from "../helpers/forms";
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

type SetupOptions = {
  activeTab?: {
    id?: number;
    pendingUrl?: string;
    title?: string;
    url?: string;
  } | null;
  activeTabReadError?: string;
  focusPatterns?: string[];
  domainPatternConfigs?: Array<{
    pattern: string;
    enableRowFilter: boolean;
  }>;
  focusDiagnosisResult?: {
    markerPresent: boolean;
    visibilityState: string;
    hidden: boolean;
    hasFocus: boolean;
  };
  focusDiagnosisError?: string;
  focusDiagnosisPending?: Promise<unknown>;
};

async function setupTablePane(
  options: SetupOptions = {}
): Promise<{ dom: JSDOM; chromeStub: PopupChromeStub }> {
  vi.resetModules();

  const dom = createPopupDom("chrome-extension://test/popup.html#pane-table");
  const chromeStub = createPopupChromeStub();
  const activeTab = options.activeTab ?? {
    id: 10,
    title: "Pocket",
    url: "https://pocket.shonenmagazine.com/title/123",
  };
  const focusPatterns = options.focusPatterns ?? [
    "pocket.shonenmagazine.com/title/*",
  ];

  const syncStore: Record<string, unknown> = {
    domainPatternConfigs: options.domainPatternConfigs ?? [
      { enableRowFilter: false, pattern: "example.com/foo*" },
    ],
    focusOverridePatterns: focusPatterns,
  };
  chromeStub.storage.sync.get.mockImplementation(
    (keys: string[], callback: (items: unknown) => void) => {
      chromeStub.runtime.lastError = null;
      const keyList = Array.isArray(keys) ? keys : [String(keys)];
      callback(Object.fromEntries(keyList.map((key) => [key, syncStore[key]])));
    }
  );
  chromeStub.storage.sync.set.mockImplementation(
    (items: Record<string, unknown>, callback: () => void) => {
      chromeStub.runtime.lastError = null;
      Object.assign(syncStore, items);
      callback();
    }
  );

  chromeStub.tabs.query.mockImplementation(
    (queryInfo: { active?: boolean }, callback: (tabs: unknown[]) => void) => {
      if (options.activeTabReadError) {
        chromeStub.runtime.lastError = { message: options.activeTabReadError };
        callback([]);
        return;
      }
      chromeStub.runtime.lastError = null;
      callback(
        queryInfo.active
          ? [activeTab]
          : [
              activeTab,
              {
                id: 20,
                lastAccessed: 300,
                url: "https://pocket.shonenmagazine.com/title/456",
              },
            ]
      );
    }
  );

  chromeStub.tabs.sendMessage.mockImplementation(
    (_tabId: number, _message: unknown, callback: (resp: unknown) => void) => {
      chromeStub.runtime.lastError = null;
      callback({ success: true });
    }
  );

  chromeStub.scripting.executeScript.mockImplementation(() => {
    if (options.focusDiagnosisPending) {
      return options.focusDiagnosisPending;
    }
    if (options.focusDiagnosisError) {
      return Promise.reject(new Error(options.focusDiagnosisError));
    }

    return Promise.resolve([
      {
        result: options.focusDiagnosisResult ?? {
          hasFocus: true,
          hidden: false,
          markerPresent: false,
          visibilityState: "visible",
        },
      },
    ]);
  });

  vi.stubGlobal("window", dom.window);
  vi.stubGlobal("document", dom.window.document);
  vi.stubGlobal("navigator", dom.window.navigator);
  vi.stubGlobal("chrome", chromeStub);
  registerPopupTestHooks();

  await act(async () => {
    await import("@/popup.ts");
    await flush(dom.window, 8);
  });

  return { chromeStub, dom };
}

async function submitPattern(
  dom: JSDOM,
  prefix: string,
  value: string
): Promise<void> {
  const doc = dom.window.document;
  const input = doc.querySelector<HTMLInputElement>(
    `[data-testid="${prefix}-input"]`
  );
  if (!input?.form) {
    throw new Error(`Missing ${prefix} form`);
  }
  const { form } = input;
  await act(async () => {
    inputValue(dom.window, input, value);
    form.requestSubmit();
    await flush(dom.window);
  });
}

afterEach(async () => {
  const currentWindow =
    "setTimeout" in globalThis.window ? globalThis.window : null;

  await act(async () => {
    cleanupPopupTestHooks();
    if (currentWindow) {
      await flush(currentWindow, 4);
    }
  });
  vi.unstubAllGlobals();
});

describe("popup Table Sort pane", { timeout: 15_000 }, () => {
  it("sends enableTableSort to the active tab and shows feedback", async () => {
    const { dom, chromeStub } = await setupTablePane();

    const enable = dom.window.document.querySelector<HTMLButtonElement>(
      '[data-testid="enable-table-sort"]'
    );
    expect(enable).not.toBeNull();

    await act(async () => {
      enable?.click();
      await flush(dom.window);
    });

    expect(chromeStub.tabs.sendMessage).toHaveBeenCalledWith(
      10,
      { action: "enableTableSort" },
      expect.any(Function)
    );
    expect(dom.window.document.body.textContent).toContain(
      "テーブルソートを有効化"
    );
  });

  it("adds and removes URL patterns in sync storage", async () => {
    const { dom, chromeStub } = await setupTablePane();

    const pane = dom.window.document.querySelector('[data-pane="pane-table"]');
    expect(pane).not.toBeNull();
    expect(pane?.textContent ?? "").toContain("example.com/foo*");

    const input = dom.window.document.querySelector<HTMLInputElement>(
      '[data-testid="pattern-input"]'
    );
    const add = dom.window.document.querySelector<HTMLButtonElement>(
      '[data-testid="pattern-add"]'
    );
    expect(input).not.toBeNull();
    expect(add).not.toBeNull();

    await act(async () => {
      inputValue(dom.window, input as HTMLInputElement, "foo.com/*");
      add?.click();
      await flush(dom.window);
    });

    expect(chromeStub.storage.sync.set).toHaveBeenCalledWith(
      expect.objectContaining({
        domainPatternConfigs: expect.arrayContaining([
          { enableRowFilter: false, pattern: "example.com/foo*" },
          { enableRowFilter: false, pattern: "foo.com/*" },
        ]),
      }),
      expect.any(Function)
    );

    const remove = dom.window.document.querySelector<HTMLButtonElement>(
      'button[data-pattern-remove="example.com/foo*"]'
    );
    expect(remove).not.toBeNull();

    await act(async () => {
      remove?.click();
      await flush(dom.window);
    });

    const lastCall = chromeStub.storage.sync.set.mock.calls.at(-1)?.[0] as
      | {
          domainPatternConfigs?: Array<{
            pattern: string;
            enableRowFilter: boolean;
          }>;
        }
      | undefined;
    expect(lastCall?.domainPatternConfigs).toEqual([
      { enableRowFilter: false, pattern: "foo.com/*" },
    ]);
  });

  it("toggles row filter per pattern", async () => {
    const { dom, chromeStub } = await setupTablePane();

    const filterToggle = dom.window.document.querySelector<HTMLButtonElement>(
      '[data-testid="row-filter-example.com/foo*"]'
    );
    expect(filterToggle).not.toBeNull();

    await act(async () => {
      filterToggle?.click();
      await flush(dom.window);
    });

    expect(chromeStub.storage.sync.set).toHaveBeenCalledWith(
      expect.objectContaining({
        domainPatternConfigs: expect.arrayContaining([
          { enableRowFilter: true, pattern: "example.com/foo*" },
        ]),
      }),
      expect.any(Function)
    );
  });

  it("limits loaded URL patterns to 200 entries", async () => {
    const domainPatternConfigs = Array.from({ length: 205 }, (_, index) => ({
      enableRowFilter: false,
      pattern: `example-${index}.com/*`,
    }));
    const { dom } = await setupTablePane({ domainPatternConfigs });

    const removeButtons = dom.window.document.querySelectorAll(
      "button[data-pattern-remove]"
    );

    expect(removeButtons).toHaveLength(200);
    expect(dom.window.document.body.textContent).toContain("example-199.com/*");
    expect(dom.window.document.body.textContent).not.toContain(
      "example-200.com/*"
    );
  });

  it("shows not-configured when the current tab is not matched", async () => {
    const { dom, chromeStub } = await setupTablePane({
      activeTab: {
        id: 10,
        title: "Other page",
        url: "https://example.com/other",
      },
    });

    const status = dom.window.document.querySelector<HTMLElement>(
      '[data-testid="focus-diagnostic-status"]'
    );
    const summary = dom.window.document.querySelector<HTMLElement>(
      '[data-testid="focus-diagnostic-summary"]'
    );

    expect(status?.textContent).toBe("未設定");
    expect(summary?.textContent).toContain("example.com/other");
    expect(chromeStub.scripting.executeScript).not.toHaveBeenCalled();
    expect(
      dom.window.document.querySelector(
        '[data-testid="focus-diagnostic-reload"]'
      )
    ).toBeNull();
  });

  it("lets users add site patterns on an unsupported tab without offering tab operations", async () => {
    const { dom, chromeStub } = await setupTablePane({
      activeTab: { id: 10, title: "Settings", url: "chrome://settings" },
    });
    const doc = dom.window.document;

    expect(doc.body.textContent).toContain(
      "対象ページを開いて、ポップアップを開き直してください。"
    );
    expect(
      doc.querySelector(
        '[data-testid="enable-table-sort"], [data-testid="focus-diagnostic-refresh"], [data-testid="focus-diagnostic-reload"]'
      )
    ).toBeNull();
    expect(chromeStub.scripting.executeScript).not.toHaveBeenCalled();
    expect(chromeStub.tabs.sendMessage).not.toHaveBeenCalled();
    expect(chromeStub.tabs.reload).not.toHaveBeenCalled();
    expect(doc.body.textContent).not.toContain("現在のURLを確認しています");

    const input = doc.querySelector<HTMLInputElement>(
      '[data-testid="focus-pattern-input"]'
    );
    const add = doc.querySelector<HTMLButtonElement>(
      '[data-testid="focus-pattern-add"]'
    );
    if (!(input && add)) {
      throw new Error("Missing the focus pattern form");
    }
    await act(async () => {
      inputValue(dom.window, input, "example.com/new/*");
      add.click();
      await flush(dom.window);
    });

    expect(chromeStub.storage.sync.set).toHaveBeenCalledWith(
      expect.objectContaining({
        focusOverridePatterns: expect.arrayContaining(["example.com/new/*"]),
      }),
      expect.any(Function)
    );
    expect(doc.body.textContent).toContain("追加しました");
    expect(doc.body.textContent).not.toContain("再読み込みすると反映されます");
  });

  it("allows a new diagnosis after reading the active tab fails", async () => {
    const { dom, chromeStub } = await setupTablePane({
      activeTabReadError: "Tab lookup failed",
    });
    const doc = dom.window.document;
    const refresh = doc.querySelector<HTMLButtonElement>(
      '[data-testid="focus-diagnostic-refresh"]'
    );
    expect(refresh).not.toBeNull();
    expect(doc.body.textContent).toContain("Tab lookup failed");
    expect(
      doc.querySelector('[data-testid="focus-diagnostic-reload"]')
    ).toBeNull();
    chromeStub.tabs.query.mockImplementation(
      (_query: unknown, callback: (tabs: unknown[]) => void) => {
        chromeStub.runtime.lastError = null;
        callback([
          { id: 10, url: "https://pocket.shonenmagazine.com/title/123" },
        ]);
      }
    );

    await act(async () => {
      refresh?.click();
      await flush(dom.window);
    });

    expect(
      doc.querySelector('[data-testid="focus-diagnostic-status"]')?.textContent
    ).toBe("要リロード");
    expect(doc.body.textContent).not.toContain("Tab lookup failed");
  });

  it("offers sorting and diagnosis only after the new page has committed", async () => {
    const next = "https://pocket.shonenmagazine.com/title/124";
    const navigatingTab = {
      id: 10,
      pendingUrl: next,
      url: "https://pocket.shonenmagazine.com/title/123",
    };
    const { dom, chromeStub } = await setupTablePane({
      activeTab: navigatingTab,
    });
    const doc = dom.window.document;
    const header = doc.querySelector(".table-pane-heading");
    const refresh = doc.querySelector<HTMLButtonElement>(
      '[data-testid="focus-diagnostic-refresh"]'
    );
    expect(header?.textContent).toContain(
      "ページの読み込みが終わってから、もう一度実行してください。"
    );
    expect(header?.textContent).toContain("再診断");
    expect(refresh).not.toBeNull();
    expect(doc.querySelector('[data-testid="enable-table-sort"]')).toBeNull();
    expect(
      doc.querySelector('[data-testid="focus-diagnostic-reload"]')
    ).toBeNull();
    expect(chromeStub.scripting.executeScript).not.toHaveBeenCalled();

    let reply: ((tabs: unknown[]) => void) | undefined;
    chromeStub.tabs.query.mockImplementation(
      (_query: unknown, callback: (tabs: unknown[]) => void) => {
        reply = callback;
      }
    );
    await act(async () => {
      refresh?.focus();
      refresh?.click();
      await flush(dom.window);
    });
    expect(refresh?.getAttribute("aria-disabled")).toBe("true");
    expect(doc.activeElement).toBe(refresh);

    await act(async () => {
      reply?.([navigatingTab]);
      await flush(dom.window);
    });
    expect(doc.querySelector('.mbu-toast-root[data-type="error"]')).toBeNull();
    expect(doc.querySelector('[data-testid="enable-table-sort"]')).toBeNull();

    await act(async () => {
      refresh?.click();
      await flush(dom.window);
      reply?.([{ id: 10, url: next }]);
      await flush(dom.window);
    });

    expect(chromeStub.scripting.executeScript).toHaveBeenCalledTimes(1);
    expect(
      doc.querySelector('[data-testid="focus-diagnostic-summary"]')?.textContent
    ).toContain("/title/124");
    expect(
      doc.querySelector('[data-testid="enable-table-sort"]')
    ).not.toBeNull();
  });

  it.each([true, false])(
    "preserves focus when a completed diagnosis removes refresh (button focused: %s)",
    async (keepRefreshFocused) => {
      const { dom, chromeStub } = await setupTablePane();
      const doc = dom.window.document;
      const refresh = doc.querySelector<HTMLButtonElement>(
        '[data-testid="focus-diagnostic-refresh"]'
      );
      const input = doc.querySelector<HTMLInputElement>(
        '[data-testid="focus-pattern-input"]'
      );
      let reply: ((tabs: unknown[]) => void) | undefined;
      chromeStub.tabs.query.mockImplementation(
        (_query: unknown, callback: (tabs: unknown[]) => void) => {
          reply = callback;
        }
      );
      await act(async () => {
        refresh?.focus();
        refresh?.click();
        await flush(dom.window);
      });
      expect(doc.activeElement).toBe(refresh);
      await act(async () => {
        if (!keepRefreshFocused) {
          input?.focus();
        }
        reply?.([{ id: 10, url: "about:blank" }]);
        await flush(dom.window);
      });
      const description = doc.querySelector(".focus-diagnostic-description");
      expect(description?.textContent).toContain(
        "ポップアップを開き直してください"
      );
      expect(
        doc.querySelector('[data-testid="focus-diagnostic-refresh"]')
      ).toBeNull();
      expect(doc.activeElement).toBe(keepRefreshFocused ? description : input);
    }
  );

  it("offers manual sorting while scripting diagnostics are pending", async () => {
    const { dom, chromeStub } = await setupTablePane({
      focusDiagnosisPending: new Promise(() => {}),
    });
    const doc = dom.window.document;
    expect(chromeStub.scripting.executeScript).toHaveBeenCalled();
    expect(
      doc.querySelector('[data-testid="enable-table-sort"]')
    ).not.toBeNull();
    expect(
      doc.querySelector('[data-testid="focus-diagnostic-status"]')?.textContent
    ).toBe("診断待ち");
  });

  it("shows reload-required when the URL matches but override is not applied", async () => {
    const { dom } = await setupTablePane({
      focusDiagnosisResult: {
        hasFocus: true,
        hidden: false,
        markerPresent: false,
        visibilityState: "visible",
      },
    });

    const status = dom.window.document.querySelector<HTMLElement>(
      '[data-testid="focus-diagnostic-status"]'
    );

    expect(status?.textContent).toBe("要リロード");
    expect(dom.window.document.body.textContent).toContain(
      "再読み込みすると反映されます"
    );
    expect(
      dom.window.document.querySelector(
        '[data-testid="focus-diagnostic-reload"]'
      )
    ).not.toBeNull();
  });

  it("shows active when the override marker and values are present", async () => {
    const { dom } = await setupTablePane({
      focusDiagnosisResult: {
        hasFocus: true,
        hidden: false,
        markerPresent: true,
        visibilityState: "visible",
      },
    });

    const status = dom.window.document.querySelector<HTMLElement>(
      '[data-testid="focus-diagnostic-status"]'
    );

    expect(status?.textContent).toBe("有効");
    expect(dom.window.document.body.textContent).toContain(
      "フォーカス維持が反映済み"
    );
    expect(
      dom.window.document.querySelector(
        '[data-testid="focus-diagnostic-reload"]'
      )
    ).toBeNull();
  });

  it("shows unavailable when main-world diagnosis cannot run", async () => {
    const { dom } = await setupTablePane({
      focusDiagnosisError: "Cannot access this page",
    });

    const status = dom.window.document.querySelector<HTMLElement>(
      '[data-testid="focus-diagnostic-status"]'
    );

    expect(status?.textContent).toBe("判定不可");
    expect(dom.window.document.body.textContent).toContain(
      "Cannot access this page"
    );
  });

  it("adds and removes focus override patterns in sync storage", async () => {
    const { dom, chromeStub } = await setupTablePane({
      activeTab: {
        id: 10,
        title: "Reader",
        url: "https://example.com/reader/42",
      },
    });

    const pane = dom.window.document.querySelector('[data-pane="pane-table"]');
    expect(pane).not.toBeNull();
    expect(pane?.textContent ?? "").toContain("フォーカス維持");
    expect(pane?.textContent ?? "").toContain(
      "pocket.shonenmagazine.com/title/*"
    );

    const input = dom.window.document.querySelector<HTMLInputElement>(
      '[data-testid="focus-pattern-input"]'
    );
    const add = dom.window.document.querySelector<HTMLButtonElement>(
      '[data-testid="focus-pattern-add"]'
    );
    expect(input).not.toBeNull();
    expect(add).not.toBeNull();

    await act(async () => {
      inputValue(dom.window, input as HTMLInputElement, "example.com/reader/*");
      add?.click();
      await flush(dom.window, 8);
    });

    expect(chromeStub.storage.sync.set).toHaveBeenCalledWith(
      expect.objectContaining({
        focusOverridePatterns: expect.arrayContaining([
          "pocket.shonenmagazine.com/title/*",
          "example.com/reader/*",
        ]),
      }),
      expect.any(Function)
    );
    expect(dom.window.document.body.textContent).toContain(
      "このタブを再読み込みすると反映されます"
    );
    expect(
      dom.window.document.querySelector<HTMLElement>(
        '[data-testid="focus-diagnostic-status"]'
      )?.textContent
    ).toBe("要リロード");

    const remove = dom.window.document.querySelector<HTMLButtonElement>(
      'button[data-focus-pattern-remove="pocket.shonenmagazine.com/title/*"]'
    );
    expect(remove).not.toBeNull();

    await act(async () => {
      remove?.click();
      await flush(dom.window, 8);
    });

    const lastCall = chromeStub.storage.sync.set.mock.calls.at(-1)?.[0] as
      | {
          focusOverridePatterns?: string[];
        }
      | undefined;
    expect(lastCall?.focusOverridePatterns).toEqual(["example.com/reader/*"]);
  });

  it("updates focus diagnostics from the next pattern list after removal", async () => {
    const { dom } = await setupTablePane({
      activeTab: {
        id: 10,
        title: "Reader",
        url: "https://example.com/reader/42",
      },
      focusPatterns: ["example.com/reader/*"],
    });

    expect(
      dom.window.document.querySelector<HTMLElement>(
        '[data-testid="focus-diagnostic-status"]'
      )?.textContent
    ).toBe("要リロード");

    const remove = dom.window.document.querySelector<HTMLButtonElement>(
      'button[data-focus-pattern-remove="example.com/reader/*"]'
    );
    expect(remove).not.toBeNull();

    await act(async () => {
      remove?.click();
      await flush(dom.window, 8);
    });

    expect(
      dom.window.document.querySelector<HTMLElement>(
        '[data-testid="focus-diagnostic-status"]'
      )?.textContent
    ).toBe("未設定");
    expect(
      dom.window.document.querySelector(
        '[data-testid="focus-diagnostic-reload"]'
      )
    ).toBeNull();
  });

  it("reloads the current tab from the diagnostic card", async () => {
    const { dom, chromeStub } = await setupTablePane({
      focusDiagnosisResult: {
        hasFocus: true,
        hidden: false,
        markerPresent: false,
        visibilityState: "visible",
      },
    });

    const reload = dom.window.document.querySelector<HTMLButtonElement>(
      '[data-testid="focus-diagnostic-reload"]'
    );
    expect(reload).not.toBeNull();

    await act(async () => {
      reload?.click();
      await flush(dom.window);
    });

    expect(chromeStub.tabs.reload).toHaveBeenCalledWith(
      10,
      undefined,
      expect.any(Function)
    );
    expect(dom.window.document.body.textContent).toContain(
      "このタブを再読み込みしました"
    );
  });

  it.each([
    { prefix: "pattern", value: "   " },
    { prefix: "pattern", value: "example.com/foo*" },
    { prefix: "focus-pattern", value: "   " },
    { prefix: "focus-pattern", value: "pocket.shonenmagazine.com/title/*" },
    { prefix: "focus-pattern", value: "example.com/path?query=1" },
  ])(
    "rejects invalid or duplicate $prefix input ($value) without saving",
    async ({ prefix, value }) => {
      const { dom, chromeStub } = await setupTablePane();

      await submitPattern(dom, prefix, value);

      expect(
        dom.window.document.querySelector(`[data-testid="${prefix}-error"]`)
          ?.textContent
      ).toBeTruthy();
      expect(chromeStub.storage.sync.set).not.toHaveBeenCalled();
    }
  );

  it.each([
    {
      action: "add",
      error: "追加に失敗しました",
      prefix: "pattern",
      selector: '[data-pattern-remove="example.com/foo*"]',
    },
    {
      action: "remove",
      error: "削除に失敗しました",
      prefix: "pattern",
      selector: '[data-pattern-remove="example.com/foo*"]',
    },
    {
      action: "toggle",
      error: "保存に失敗しました",
      prefix: "pattern",
      selector: '[data-testid="row-filter-example.com/foo*"]',
    },
    {
      action: "add",
      error: "追加に失敗しました",
      prefix: "focus-pattern",
      selector:
        '[data-focus-pattern-remove="pocket.shonenmagazine.com/title/*"]',
    },
    {
      action: "remove",
      error: "削除に失敗しました",
      prefix: "focus-pattern",
      selector:
        '[data-focus-pattern-remove="pocket.shonenmagazine.com/title/*"]',
    },
  ])(
    "restores the persisted $prefix after a failed $action",
    async ({ prefix, selector, action, error }) => {
      const { dom, chromeStub } = await setupTablePane();
      const doc = dom.window.document;
      const control = doc.querySelector<HTMLButtonElement>(selector);
      const newPattern = "unsaved.example.com/*";
      chromeStub.storage.sync.set.mockImplementationOnce(
        (_items: unknown, callback: () => void) => {
          chromeStub.runtime.lastError = { message: "Write failed" };
          callback();
          chromeStub.runtime.lastError = null;
        }
      );

      if (action === "add") {
        await submitPattern(dom, prefix, newPattern);
      } else {
        await act(async () => {
          control?.click();
          await flush(dom.window);
        });
      }

      expect(doc.querySelector(selector)).not.toBeNull();
      expect(doc.body.textContent).not.toContain(newPattern);
      if (action === "toggle") {
        expect(doc.querySelector(selector)?.getAttribute("aria-checked")).toBe(
          "false"
        );
      }
      expect(
        doc.querySelector('.mbu-toast-root[data-type="error"]')?.textContent
      ).toContain(error);
    }
  );

  it("reports a failed table sort message without claiming success", async () => {
    const { dom, chromeStub } = await setupTablePane();
    const doc = dom.window.document;
    const message = "No receiving content script";
    chromeStub.tabs.sendMessage.mockImplementationOnce(
      (
        _tabId: number,
        _payload: unknown,
        callback: (response?: unknown) => void
      ) => {
        chromeStub.runtime.lastError = { message };
        callback();
        chromeStub.runtime.lastError = null;
      }
    );

    await act(async () => {
      doc
        .querySelector<HTMLButtonElement>('[data-testid="enable-table-sort"]')
        ?.click();
      await flush(dom.window);
    });

    expect(
      doc.querySelector('.mbu-toast-root[data-type="error"]')?.textContent
    ).toContain(message);
    expect(
      doc.querySelector('.mbu-toast-root[data-type="success"]')
    ).toBeNull();
  });

  it.each([
    { hasFocus: true, hidden: true, visibilityState: "visible" },
    { hasFocus: false, hidden: false, visibilityState: "visible" },
    { hasFocus: true, hidden: false, visibilityState: "hidden" },
  ])(
    "requires reload despite the marker when visibility or focus is wrong (%#)",
    async (diagnosis) => {
      const { dom } = await setupTablePane({
        focusDiagnosisResult: { ...diagnosis, markerPresent: true },
      });

      expect(
        dom.window.document.querySelector(
          '[data-testid="focus-diagnostic-status"]'
        )?.textContent
      ).toBe("要リロード");
      expect(
        dom.window.document.querySelector(
          '[data-testid="focus-diagnostic-reload"]'
        )
      ).not.toBeNull();
    }
  );

  it("keeps the newer diagnosis when the removed pattern's diagnosis finishes late", async () => {
    const pending = Promise.withResolvers<unknown>();
    const { dom, chromeStub } = await setupTablePane({
      focusDiagnosisPending: pending.promise,
    });
    const doc = dom.window.document;
    const status = () =>
      doc.querySelector('[data-testid="focus-diagnostic-status"]')?.textContent;
    expect(chromeStub.scripting.executeScript).toHaveBeenCalled();

    await act(async () => {
      doc
        .querySelector<HTMLButtonElement>(
          '[data-focus-pattern-remove="pocket.shonenmagazine.com/title/*"]'
        )
        ?.click();
      await flush(dom.window);
    });
    expect(status()).toBe("未設定");

    await act(async () => {
      pending.resolve([
        {
          result: {
            hasFocus: true,
            hidden: false,
            markerPresent: true,
            visibilityState: "visible",
          },
        },
      ]);
      await flush(dom.window);
    });

    expect(status()).toBe("未設定");
  });

  it("reports a failed tab reload without claiming success", async () => {
    const { dom, chromeStub } = await setupTablePane();
    const doc = dom.window.document;
    const message = "Tab closed before reload";
    chromeStub.tabs.reload.mockImplementationOnce(
      (_tabId: number, _options: unknown, callback: () => void) => {
        chromeStub.runtime.lastError = { message };
        callback();
        chromeStub.runtime.lastError = null;
      }
    );

    await act(async () => {
      doc
        .querySelector<HTMLButtonElement>(
          '[data-testid="focus-diagnostic-reload"]'
        )
        ?.click();
      await flush(dom.window);
    });

    expect(
      doc.querySelector('.mbu-toast-root[data-type="error"]')?.textContent
    ).toContain(message);
    expect(
      doc.querySelector('.mbu-toast-root[data-type="success"]')
    ).toBeNull();
    expect(
      doc.querySelector('[data-testid="focus-diagnostic-reload"]')
    ).not.toBeNull();
  });
});
