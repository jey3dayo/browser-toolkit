import { Result } from "@praha/byethrow";
import type { JSDOM } from "jsdom";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { safeParse } from "valibot";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { i18n } from "@/i18n";
import { PopupApp } from "@/popup/App";
import { getNavigationItems, navigationItems } from "@/popup/navigation-items";
import { type NotionForm, NotionRequestSchema } from "@/schemas/notion";
import { flush } from "../helpers/async";
import {
  createPopupChromeStub,
  type PopupChromeStub,
} from "../helpers/popupChromeStub";
import { createPopupDom } from "../helpers/popupDom";

(
  globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

describe("popup navigation (React + Base UI Tabs)", () => {
  let dom: JSDOM;
  let chromeStub: PopupChromeStub;

  const mountDom = (url: string): void => {
    dom = createPopupDom(url);
    chromeStub = createPopupChromeStub();
    vi.stubGlobal("window", dom.window);
    vi.stubGlobal("document", dom.window.document);
    vi.stubGlobal("navigator", dom.window.navigator);
    vi.stubGlobal("chrome", chromeStub);
  };

  beforeEach(() => {
    vi.resetModules();
    mountDom("chrome-extension://test/popup.html#pane-table");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("derives initial tab from location.hash", async () => {
    const rootEl = dom.window.document.getElementById("root");
    if (!rootEl) {
      throw new Error("missing #root");
    }

    const root = createRoot(rootEl);
    await act(async () => {
      root.render(<PopupApp />);
      await flush(dom.window);
    });

    expect(dom.window.location.hash).toBe("#pane-table");
    expect(
      dom.window.document.querySelector('[data-pane="pane-table"]')
    ).not.toBeNull();
    expect(
      dom.window.document.querySelector('[data-pane="pane-actions"]')
    ).toBeNull();

    act(() => {
      root.unmount();
    });
  });

  it("falls back to the surface default when the hash names a pane of the other surface", async () => {
    vi.unstubAllGlobals();
    mountDom("chrome-extension://test/popup.html#pane-settings");

    const rootEl = dom.window.document.getElementById("root");
    if (!rootEl) {
      throw new Error("missing #root");
    }

    const root = createRoot(rootEl);
    await act(async () => {
      root.render(<PopupApp />);
      await flush(dom.window);
    });

    expect(dom.window.location.hash).toBe("#pane-home");
    expect(
      dom.window.document.querySelector('[data-pane="pane-settings"]')
    ).toBeNull();

    act(() => {
      root.unmount();
    });
  });

  it("opens the home pane for an initial popup #pane-notion hash", async () => {
    vi.unstubAllGlobals();
    mountDom("chrome-extension://test/popup.html#pane-notion");

    const rootEl = dom.window.document.getElementById("root");
    if (!rootEl) {
      throw new Error("missing #root");
    }

    const root = createRoot(rootEl);
    await act(async () => {
      root.render(<PopupApp />);
      await flush(dom.window);
    });

    expect(dom.window.location.hash).toBe("#pane-home");
    expect(
      dom.window.document.querySelector('[data-pane="pane-home"]')
    ).not.toBeNull();
    expect(
      dom.window.document.querySelector('[data-pane="pane-notion"]')
    ).toBeNull();

    act(() => {
      root.unmount();
    });
  });

  it("opens the home pane when the popup hash changes to #pane-notion", async () => {
    const rootEl = dom.window.document.getElementById("root");
    if (!rootEl) {
      throw new Error("missing #root");
    }

    const root = createRoot(rootEl);
    await act(async () => {
      root.render(<PopupApp />);
      await flush(dom.window);
    });

    await act(async () => {
      dom.window.location.hash = "#pane-notion";
      dom.window.dispatchEvent(new dom.window.HashChangeEvent("hashchange"));
      await flush(dom.window);
    });

    expect(dom.window.location.hash).toBe("#pane-home");
    expect(
      dom.window.document.querySelector('[data-pane="pane-home"]')
    ).not.toBeNull();
    expect(
      dom.window.document.querySelector('[data-pane="pane-table"]')
    ).toBeNull();

    act(() => {
      root.unmount();
    });
  });

  it("opens the manage panes on the options surface", async () => {
    vi.unstubAllGlobals();
    mountDom("chrome-extension://test/options.html#pane-settings");

    const rootEl = dom.window.document.getElementById("root");
    if (!rootEl) {
      throw new Error("missing #root");
    }

    const root = createRoot(rootEl);
    await act(async () => {
      root.render(<PopupApp surface="options" />);
      await flush(dom.window);
    });

    expect(dom.window.location.hash).toBe("#pane-settings");
    expect(
      dom.window.document.querySelector('[data-pane="pane-settings"]')
    ).not.toBeNull();

    act(() => {
      root.unmount();
    });
  });

  it("lists the six management tabs on the options rail without a group break", async () => {
    vi.unstubAllGlobals();
    mountDom("chrome-extension://test/options.html#pane-settings");

    const rootEl = dom.window.document.getElementById("root");
    if (!rootEl) {
      throw new Error("missing #root");
    }

    const root = createRoot(rootEl);
    await act(async () => {
      root.render(<PopupApp surface="options" />);
      await flush(dom.window);
    });

    const railTabs = dom.window.document.querySelectorAll(
      'aside.sidebar [role="tab"]'
    );
    expect(railTabs.length).toBe(6);
    expect(
      Array.from(railTabs, (tab) => tab.getAttribute("data-value"))
    ).toEqual([
      "pane-notion",
      "pane-search-engines",
      "pane-search-groups",
      "pane-templates",
      "pane-history",
      "pane-settings",
    ]);
    expect(
      dom.window.document.querySelectorAll("aside.sidebar .nav-group-separator")
        .length
    ).toBe(0);
    expect(
      dom.window.document
        .querySelector('[role="tab"][data-value="pane-notion"]')
        ?.getAttribute("aria-label")
    ).toBe("Notion");

    act(() => {
      root.unmount();
    });
  });

  it("moves keyboard focus between management tabs", async () => {
    vi.unstubAllGlobals();
    mountDom("chrome-extension://test/options.html#pane-search-engines");

    const rootEl = dom.window.document.getElementById("root");
    if (!rootEl) {
      throw new Error("missing #root");
    }

    const root = createRoot(rootEl);
    await act(async () => {
      root.render(<PopupApp surface="options" />);
      await flush(dom.window);
    });

    const searchEnginesTab = dom.window.document.querySelector<HTMLElement>(
      'aside.sidebar [role="tab"][data-value="pane-search-engines"]'
    );
    await act(async () => {
      searchEnginesTab?.focus();
      searchEnginesTab?.dispatchEvent(
        new dom.window.KeyboardEvent("keydown", {
          bubbles: true,
          key: "ArrowRight",
        })
      );
      await flush(dom.window);
    });

    expect(dom.window.document.activeElement?.getAttribute("data-value")).toBe(
      "pane-search-groups"
    );

    act(() => {
      root.unmount();
    });
  });

  it("falls back to settings for an initial popup-only Options hash and drops its focus", async () => {
    vi.unstubAllGlobals();
    mountDom("chrome-extension://test/options.html#pane-actions?focus=token");

    const rootEl = dom.window.document.getElementById("root");
    if (!rootEl) {
      throw new Error("missing #root");
    }

    const root = createRoot(rootEl);
    await act(async () => {
      root.render(<PopupApp surface="options" />);
      await flush(dom.window);
    });

    expect(dom.window.location.hash).toBe("#pane-settings");
    expect(
      dom.window.document.querySelector('[data-pane="pane-actions"]')
    ).toBeNull();
    expect(dom.window.document.activeElement).not.toBe(
      dom.window.document.querySelector('[data-testid="ai-token"]')
    );

    act(() => {
      root.unmount();
    });
  });

  it("keeps the popup rail limited to the daily panes", async () => {
    const rootEl = dom.window.document.getElementById("root");
    if (!rootEl) {
      throw new Error("missing #root");
    }

    const root = createRoot(rootEl);
    await act(async () => {
      root.render(<PopupApp />);
      await flush(dom.window);
    });

    const railTabs = dom.window.document.querySelectorAll(
      'aside.sidebar [role="tab"]'
    );
    expect(railTabs.length).toBe(getNavigationItems("popup").length);
    const railValues = Array.from(railTabs, (tab) =>
      tab.getAttribute("data-value")
    );
    expect(railValues).toEqual([
      "pane-home",
      "pane-actions",
      "pane-calendar",
      "pane-create-link",
      "pane-search-blocklist",
      "pane-table",
    ]);
    expect(railValues[0]).toBe("pane-home");
    expect(
      dom.window.document
        .querySelector('[data-value="pane-home"]')
        ?.getAttribute("aria-label")
    ).toBe("Notion 保存");
    expect(
      dom.window.document.querySelector(
        'aside.sidebar [role="tab"][data-value="pane-settings"]'
      )
    ).toBeNull();

    act(() => {
      root.unmount();
    });
  });

  it.each(
    (["popup", "options"] as const).flatMap((surface) =>
      getNavigationItems(surface).map((item) => ({
        page: surface === "popup" ? "popup.html" : "options.html",
        paneId: item.id,
        surface,
      }))
    )
  )(
    "renders the $paneId pane for its rail item on the $surface surface",
    async ({ page, paneId, surface }) => {
      vi.unstubAllGlobals();
      mountDom(`chrome-extension://test/${page}#${paneId}`);

      const rootEl = dom.window.document.getElementById("root");
      if (!rootEl) {
        throw new Error("missing #root");
      }

      const root = createRoot(rootEl);
      await act(async () => {
        root.render(<PopupApp surface={surface} />);
        await flush(dom.window);
      });

      expect(
        dom.window.document.querySelector(
          `[role="tab"][data-value="${paneId}"]`
        )
      ).not.toBeNull();
      expect(
        dom.window.document.querySelector(`[data-pane="${paneId}"]`)
      ).not.toBeNull();

      act(() => {
        root.unmount();
      });
    }
  );

  it("names the home tab and keeps one heading when the clip cannot open", async () => {
    vi.unstubAllGlobals();
    mountDom("chrome-extension://test/popup.html#pane-home");

    const rootEl = dom.window.document.getElementById("root");
    if (!rootEl) {
      throw new Error("missing #root");
    }

    const root = createRoot(rootEl);
    await act(async () => {
      root.render(<PopupApp />);
      await flush(dom.window);
    });

    const homeTab = dom.window.document.querySelector(
      '[role="tab"][data-value="pane-home"]'
    );
    expect(homeTab?.getAttribute("aria-label")).toBe("Notion 保存");
    expect(homeTab?.querySelector(".nav-label")?.textContent).toBe(
      "Notion 保存"
    );
    const headings = dom.window.document.querySelectorAll("h1");
    expect(headings).toHaveLength(1);
    expect(headings[0]?.textContent).toBe("Notion 保存");

    act(() => {
      root.unmount();
    });
  });

  it("keeps navigation metadata as translation keys for render-time resolution", () => {
    expect(navigationItems[0]).toMatchObject({
      ariaLabelKey: "navigation.home",
      labelKey: "navigation.home",
    });
    expect(navigationItems[0]).not.toHaveProperty("label");
    expect(navigationItems[0]).not.toHaveProperty("ariaLabel");
  });

  it("defines sidebar chrome labels in i18n resources", () => {
    expect(i18n.t("sidebar.menu")).toBe("メニュー");
    expect(i18n.t("common.close")).toBe("閉じる");
  });

  it("follows external hash changes and ignores panes of the other surface", async () => {
    const rootEl = dom.window.document.getElementById("root");
    if (!rootEl) {
      throw new Error("missing #root");
    }

    const root = createRoot(rootEl);
    await act(async () => {
      root.render(<PopupApp />);
      await flush(dom.window);
    });

    await act(async () => {
      dom.window.location.hash = "#pane-create-link";
      dom.window.dispatchEvent(new dom.window.HashChangeEvent("hashchange"));
      await flush(dom.window);
    });

    expect(
      dom.window.document.querySelector('[data-pane="pane-create-link"]')
    ).not.toBeNull();

    await act(async () => {
      dom.window.location.hash = "#pane-settings";
      dom.window.dispatchEvent(new dom.window.HashChangeEvent("hashchange"));
      await flush(dom.window);
    });

    expect(
      dom.window.document.querySelector('[data-pane="pane-create-link"]')
    ).not.toBeNull();
    expect(
      dom.window.document.querySelector('[data-pane="pane-settings"]')
    ).toBeNull();

    act(() => {
      root.unmount();
    });
  });

  it("falls back to settings for a live popup-only Options hash and drops its focus", async () => {
    vi.unstubAllGlobals();
    mountDom("chrome-extension://test/options.html#pane-settings");

    const rootEl = dom.window.document.getElementById("root");
    if (!rootEl) {
      throw new Error("missing #root");
    }

    const root = createRoot(rootEl);
    await act(async () => {
      root.render(<PopupApp surface="options" />);
      await flush(dom.window);
    });

    await act(async () => {
      dom.window.location.hash = "#pane-actions?focus=token";
      dom.window.dispatchEvent(new dom.window.HashChangeEvent("hashchange"));
      await flush(dom.window);
    });

    expect(dom.window.location.hash).toBe("#pane-settings");
    expect(
      dom.window.document.querySelector('[data-pane="pane-actions"]')
    ).toBeNull();
    expect(dom.window.document.activeElement).not.toBe(
      dom.window.document.querySelector('[data-testid="ai-token"]')
    );

    act(() => {
      root.unmount();
    });
  });

  const NOTION_FORM: NotionForm = {
    clipAction: "bookmark",
    databaseId: "295ea6a4-eaa8-4aac-836e-70f58b27a4a4",
    dataSourceId: "7a0f31ae-5cca-42d9-9ef5-0235c21b9508",
    defaults: [{ propertyId: "title", type: "title", value: "記事名" }],
    defaultUrl: "https://example.test/article",
    detectExistingPages: false,
    id: "b7c65d60-0c76-4482-b715-2a42e98070fe",
    revision: 1,
    schemaVersion: 2,
  };

  const stubNotionForm = (): ((result: unknown) => void)[] => {
    const form = NOTION_FORM;
    const completeSaves: ((result: unknown) => void)[] = [];
    chromeStub.storage.local.get.mockImplementation(
      (_keys: string[], respond: (data: unknown) => void) =>
        respond({ notionApiToken: "ntn_dummy", notionForms: [form] })
    );
    chromeStub.runtime.sendMessage.mockImplementation(
      (message: unknown, respond: (data: unknown) => void) => {
        const parsed = safeParse(NotionRequestSchema, message);
        if (parsed.success && parsed.output.action === "notionReadForms") {
          respond(Result.succeed([form]));
        } else if (
          parsed.success &&
          parsed.output.action === "notionResolveDestinations"
        ) {
          respond(
            Result.succeed([
              {
                connectionId: "a".repeat(64),
                databaseId: form.databaseId,
                dataSourceId: form.dataSourceId,
                label: "記事一覧",
              },
            ])
          );
        } else if (
          parsed.success &&
          parsed.output.action === "notionGetDatabaseSchema"
        ) {
          respond(
            Result.succeed({
              databaseId: form.databaseId,
              dataSourceId: form.dataSourceId,
              properties: [{ id: "title", name: "Title", type: "title" }],
            })
          );
        } else if (
          parsed.success &&
          parsed.output.action === "notionCreatePage"
        ) {
          completeSaves.push(respond);
        } else {
          respond({ ok: true });
        }
      }
    );
    return completeSaves;
  };

  it.each([{ hash: "#pane-home" }, { hash: "#pane-home?focus=notion-clip" }])(
    "opens the clip directly on $hash and focuses the title field",
    async ({ hash }) => {
      vi.unstubAllGlobals();
      mountDom(`chrome-extension://test/popup.html${hash}`);
      stubNotionForm();
      const rootEl = dom.window.document.getElementById("root");
      if (!rootEl) {
        throw new Error("missing #root");
      }
      const root = createRoot(rootEl);
      const focusedElements: (EventTarget | null)[] = [];
      dom.window.document.addEventListener("focusin", ({ target }) =>
        focusedElements.push(target)
      );
      try {
        await act(async () => {
          root.render(<PopupApp />);
          await flush(dom.window);
        });
        const home = dom.window.document.querySelector(
          '[data-pane="pane-home"]'
        );
        const heading = home?.querySelector("h1");
        expect(heading?.textContent).toBe("記事一覧");
        expect(dom.window.document.querySelectorAll("h1")).toHaveLength(1);
        expect(
          home?.querySelector("form")?.getAttribute("aria-labelledby")
        ).toBe(heading?.id);
        const titleField = home?.querySelector<HTMLInputElement>(
          ".notion-editor-inputs input"
        );
        expect(titleField?.value).not.toBe("");
        expect(focusedElements).toEqual([titleField]);
        expect(dom.window.location.hash).toBe("#pane-home");
      } finally {
        act(() => root.unmount());
      }
    }
  );

  it.each([{ finishesWhileAway: false }, { finishesWhileAway: true }])(
    "retains a Notion save across rail navigation (finishes while away: $finishesWhileAway)",
    async ({ finishesWhileAway }) => {
      const completeSaves = stubNotionForm();
      const rootEl = dom.window.document.getElementById("root");
      if (!rootEl) {
        throw new Error("missing #root");
      }
      const root = createRoot(rootEl);
      const click = async (button: HTMLButtonElement | undefined | null) => {
        if (!button) {
          throw new Error("Expected an actionable control");
        }
        await act(async () => {
          button.focus();
          button.click();
          await flush(dom.window);
        });
      };
      const saveButton = () =>
        dom.window.document.querySelector<HTMLButtonElement>(
          '[data-pane="pane-home"] button.notion-save-button'
        );
      const railTab = (pane: string) =>
        dom.window.document.querySelector<HTMLButtonElement>(
          `[role="tab"][data-value="pane-${pane}"]`
        );
      const finishSave = async () => {
        await act(async () => {
          completeSaves[0]?.(
            Result.succeed({
              pageId: "74b37ecf-37f5-4ac2-8d7e-6a7ab89efe31",
              url: "https://www.notion.so/saved",
            })
          );
          await flush(dom.window);
        });
      };
      try {
        await act(async () => {
          root.render(<PopupApp />);
          await flush(dom.window);
        });
        expect(
          dom.window.document.querySelector('[data-pane="pane-home"]')
        ).toBeNull();
        await click(railTab("home"));
        await click(saveButton());
        expect(completeSaves).toHaveLength(1);
        const tableTab = railTab("table");
        await click(tableTab);
        const tableHeadings = dom.window.document.querySelectorAll("h1");
        expect(tableHeadings).toHaveLength(1);
        expect(tableHeadings[0]?.textContent).toBe("サイト別機能");
        if (finishesWhileAway) {
          await finishSave();
          expect(dom.window.document.activeElement).toBe(tableTab);
        }
        await click(railTab("home"));
        if (!finishesWhileAway) {
          const saving = saveButton();
          expect(saving?.textContent).toBe("保存中");
          expect(saving?.getAttribute("aria-disabled")).toBe("true");
          await click(saving);
          await finishSave();
        }
        const saved = dom.window.document.querySelector(
          '[data-pane="pane-home"] h1'
        );
        expect(saved?.textContent).toBe("Notion に保存しました");
        expect(dom.window.document.activeElement).toBe(saved);
        expect(completeSaves).toHaveLength(1);
      } finally {
        act(() => root.unmount());
      }
    }
  );

  it("switches tabs and synchronizes hash", async () => {
    const rootEl = dom.window.document.getElementById("root");
    if (!rootEl) {
      throw new Error("missing #root");
    }

    const root = createRoot(rootEl);
    await act(async () => {
      root.render(<PopupApp />);
      await flush(dom.window);
    });

    const createLinkTab = dom.window.document.querySelector<HTMLButtonElement>(
      '[role="tab"][data-value="pane-create-link"]'
    );
    await act(async () => {
      createLinkTab?.click();
      await flush(dom.window);
    });

    expect(dom.window.location.hash).toBe("#pane-create-link");
    expect(
      dom.window.document.querySelector('[data-pane="pane-create-link"]')
    ).not.toBeNull();

    act(() => {
      root.unmount();
    });
  });
});
