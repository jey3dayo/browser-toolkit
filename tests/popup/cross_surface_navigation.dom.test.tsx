import { Result } from "@praha/byethrow";
import type { JSDOM } from "jsdom";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { safeParse } from "valibot";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vite-plus/test";
import { PopupApp } from "@/popup/App";
import { NotionRequestSchema } from "@/schemas/notion";
import { flush } from "../helpers/async";
import { inputValue } from "../helpers/forms";
import {
  createPopupChromeStub,
  type PopupChromeStub,
} from "../helpers/popupChromeStub";
import { createPopupDom } from "../helpers/popupDom";
import {
  CONNECTION_ID,
  FORM,
  INITIAL_TAB,
  schema,
} from "./notion_pane_fixture";

const mocks = vi.hoisted(() => ({
  openOptionsPane: vi.fn(),
}));

vi.mock("@/popup/runtime", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/popup/runtime")>();
  return {
    ...actual,
    createPopupRuntime: () => ({
      ...actual.createPopupRuntime(),
      openOptionsPane: mocks.openOptionsPane,
    }),
  };
});

(
  globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

describe("popup cross-surface navigation", () => {
  let dom: JSDOM;
  let chromeStub: PopupChromeStub;

  beforeEach(() => {
    vi.resetModules();
    mocks.openOptionsPane.mockResolvedValue(Result.succeed());

    dom = createPopupDom("chrome-extension://test/popup.html#pane-actions");
    chromeStub = createPopupChromeStub();
    vi.stubGlobal("window", dom.window);
    vi.stubGlobal("document", dom.window.document);
    vi.stubGlobal("navigator", dom.window.navigator);
    vi.stubGlobal("chrome", chromeStub);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    mocks.openOptionsPane.mockReset();
  });

  function stubNotionClip() {
    const saves: ((response: unknown) => void)[] = [];
    chromeStub.storage.local.get.mockImplementation((_keys, respond) => {
      respond({ notionApiToken: "ntn_example_for_test" });
    });
    chromeStub.runtime.sendMessage.mockImplementation((message, respond) => {
      const parsed = safeParse(NotionRequestSchema, message);
      if (!parsed.success) {
        respond({ ok: true });
        return;
      }
      const request = parsed.output;
      switch (request.action) {
        case "notionReadForms":
          respond(Result.succeed([FORM]));
          return;
        case "notionResolveDestinations":
          respond(
            Result.succeed(
              request.destinations.map((destination) => ({
                ...destination,
                connectionId: CONNECTION_ID,
                label: "記事一覧",
              }))
            )
          );
          return;
        case "notionGetDatabaseSchema":
          respond(Result.succeed(schema()));
          return;
        case "notionCreatePage":
          saves.push(respond);
          return;
        default:
          respond(Result.fail({ kind: "invalid-request" }));
      }
    });
    return saves;
  }

  async function click(button: HTMLButtonElement | null) {
    if (!button) {
      throw new Error("Button not found");
    }
    await act(async () => {
      button.click();
      await flush(dom.window);
    });
  }

  async function aiSettingsLink() {
    const summary = Array.from(
      dom.window.document.querySelectorAll<HTMLButtonElement>(
        "[data-action-id]"
      )
    ).find((button) => button.textContent?.trim() === "要約");
    await click(summary ?? null);
    return (
      Array.from(
        dom.window.document.querySelectorAll<HTMLButtonElement>("button")
      ).find((button) => button.textContent === "→ 設定を開く") ?? null
    );
  }

  it.each(["home", "table", "actions"])(
    "keeps the Notion draft on cancel from the %s pane and opens settings on discard",
    async (pane) => {
      const close = vi.spyOn(dom.window, "close").mockImplementation(() => {});
      stubNotionClip();
      const rootEl = dom.window.document.getElementById("root");
      if (!rootEl) {
        throw new Error("missing #root");
      }
      dom.window.location.hash = "#pane-home";
      const root = createRoot(rootEl);
      const query = <T extends Element>(selector: string) =>
        dom.window.document.querySelector<T>(selector);
      try {
        await act(async () => {
          root.render(<PopupApp />);
          await flush(dom.window);
        });
        const title = query<HTMLInputElement>(".notion-editor-inputs input");
        if (!title) {
          throw new Error("Missing Notion title field");
        }
        await act(async () => {
          inputValue(dom.window, title, "編集中のタイトル");
          await flush(dom.window);
        });
        if (pane !== "home") {
          await click(query(`button[data-value="pane-${pane}"]`));
        }
        const settings =
          pane === "actions"
            ? await aiSettingsLink()
            : query<HTMLButtonElement>('[data-value="open-options"]');
        settings?.focus();
        const body = query<HTMLElement>(".content-body");
        if (!body) {
          throw new Error("Missing scroll container");
        }
        body.scrollTop = 80;
        await click(settings);
        expect(mocks.openOptionsPane).not.toHaveBeenCalled();
        expect(close).not.toHaveBeenCalled();
        const cancel = query<HTMLButtonElement>(
          '[role="dialog"] button:first-child'
        );
        expect(cancel?.textContent).toBe("操作を取り消す");
        await click(cancel);
        expect(dom.window.location.hash).toBe(`#pane-${pane}`);
        expect(dom.window.document.activeElement).toBe(settings);
        expect(body.scrollTop).toBe(80);
        expect(mocks.openOptionsPane).not.toHaveBeenCalled();
        if (pane !== "home") {
          await click(query('button[data-value="pane-home"]'));
        }
        expect(query(".notion-editor-inputs input")).toBe(title);
        expect(title.value).toBe("編集中のタイトル");
        await click(settings);
        await click(query('[role="dialog"] button:last-child'));
        expect(mocks.openOptionsPane).toHaveBeenCalledExactlyOnceWith(
          "pane-settings",
          pane === "actions" ? { focus: "token" } : undefined
        );
        expect(close).toHaveBeenCalledOnce();
      } finally {
        act(() => root.unmount());
      }
    }
  );

  it("keeps an edited link when opening settings during a Notion save", async () => {
    const close = vi.spyOn(dom.window, "close").mockImplementation(() => {});
    const saves = stubNotionClip();
    const rootEl = dom.window.document.getElementById("root");
    if (!rootEl) {
      throw new Error("missing #root");
    }
    dom.window.location.hash = "#pane-home";
    const root = createRoot(rootEl);
    const button = (selector: string) =>
      dom.window.document.querySelector<HTMLButtonElement>(selector);
    try {
      await act(async () => {
        root.render(<PopupApp />);
        await flush(dom.window);
      });
      await click(button(".notion-save-button"));
      expect(saves).toHaveLength(1);
      await click(button('button[data-value="pane-create-link"]'));
      const linkTitle = dom.window.document.querySelector<HTMLInputElement>(
        '[data-testid="create-link-title"]'
      );
      if (!linkTitle) {
        throw new Error("Missing link title field");
      }
      await act(async () => {
        inputValue(dom.window, linkTitle, "編集中のリンク");
        await flush(dom.window);
      });
      const settings = button('[data-value="open-options"]');
      await click(settings);
      expect(dom.window.location.hash).toBe("#pane-create-link");
      expect(linkTitle.isConnected).toBe(true);
      expect(linkTitle.value).toBe("編集中のリンク");
      expect(dom.window.document.body.textContent).toContain(
        "Notion に保存中です。クリップ画面で保存結果を確認してから移動してください。"
      );
      expect(mocks.openOptionsPane).not.toHaveBeenCalled();
      expect(close).not.toHaveBeenCalled();
      await click(button('button[data-value="pane-actions"]'));
      const aiSettings = await aiSettingsLink();
      await click(aiSettings);
      expect(dom.window.location.hash).toBe("#pane-actions");
      expect(mocks.openOptionsPane).not.toHaveBeenCalled();
      expect(close).not.toHaveBeenCalled();
      await click(button('button[data-value="pane-home"]'));
      expect(button(".notion-save-button")?.textContent).toBe("保存中");
      await act(async () => {
        saves[0](
          Result.succeed({
            pageId: "74b37ecf-37f5-4ac2-8d7e-6a7ab89efe31",
            url: "https://www.notion.so/saved",
          })
        );
        await flush(dom.window);
      });
      expect(dom.window.document.body.textContent).toContain(
        "Notion に保存しました"
      );
      expect(mocks.openOptionsPane).not.toHaveBeenCalled();
      await click(settings);
      expect(mocks.openOptionsPane).toHaveBeenCalledOnce();
      expect(close).toHaveBeenCalledOnce();
    } finally {
      act(() => root.unmount());
    }
  });

  it.each([true, false])(
    "keeps the Options trial open when settings is clicked during a save (edited: %s)",
    async (edited) => {
      const saves = stubNotionClip();
      chromeStub.tabs.getCurrent.mockResolvedValue({ id: 2, windowId: 1 });
      chromeStub.tabs.query.mockResolvedValue([INITIAL_TAB]);
      chromeStub.tabs.get.mockResolvedValue(INITIAL_TAB);
      dom.window.location.hash = `#pane-notion?focus=notion-edit-form&form=${FORM.id}`;
      const rootEl = dom.window.document.getElementById("root");
      if (!rootEl) {
        throw new Error("missing #root");
      }
      const root = createRoot(rootEl);
      const { document } = dom.window;
      try {
        await act(async () => {
          root.render(<PopupApp surface="options" />);
          await flush(dom.window);
        });
        const tryClip = Array.from(
          document.querySelectorAll<HTMLButtonElement>("button")
        ).find((button) => button.textContent === "クリップ画面で試す");
        await click(tryClip ?? null);
        const titleField = document.querySelector<HTMLInputElement>(
          ".notion-editor-inputs input"
        );
        if (!titleField) {
          throw new Error("Missing clip title field");
        }
        const expectedTitle = edited ? "残すタイトル" : titleField.value;
        if (edited) {
          await act(async () => {
            inputValue(dom.window, titleField, expectedTitle);
            await flush(dom.window);
          });
        }
        await click(document.querySelector(".notion-save-button"));
        expect(saves).toHaveLength(1);
        await click(
          document.querySelector('[role="tab"][data-value="pane-settings"]')
        );
        expect(dom.window.location.hash).toBe("#pane-notion");
        expect(document.querySelector(".confirm-dialog")).toBeNull();
        expect(document.body.textContent).toContain("保存結果を確認してから");

        await act(async () => {
          saves[0](Result.fail({ kind: "network" }));
          await flush(dom.window);
        });
        expect(document.querySelector('[role="alert"]')?.textContent).toContain(
          "Notion に接続できませんでした。"
        );
        expect(document.querySelector(".notion-editor-inputs input")).toBe(
          titleField
        );
        expect(titleField.value).toBe(expectedTitle);
      } finally {
        act(() => root.unmount());
      }
    }
  );

  it("opens the options page and closes the popup from the settings rail item", async () => {
    const close = vi
      .spyOn(dom.window, "close")
      .mockImplementation(() => undefined);

    const rootEl = dom.window.document.getElementById("root");
    if (!rootEl) {
      throw new Error("missing #root");
    }

    const root = createRoot(rootEl);
    await act(async () => {
      root.render(<PopupApp />);
      await flush(dom.window);
    });

    const settingsButton = dom.window.document.querySelector<HTMLButtonElement>(
      'aside.sidebar button[data-value="open-options"]'
    );
    expect(settingsButton).not.toBeNull();
    expect(settingsButton?.getAttribute("role")).not.toBe("tab");
    expect(settingsButton?.type).toBe("button");
    expect(
      settingsButton?.previousElementSibling?.classList.contains(
        "nav-group-separator"
      )
    ).toBe(true);

    await act(async () => {
      settingsButton?.click();
      await flush(dom.window);
    });

    expect(mocks.openOptionsPane).toHaveBeenCalledWith(
      "pane-settings",
      undefined
    );
    expect(close).toHaveBeenCalled();

    act(() => {
      root.unmount();
    });
  });

  it.each(["failure", "rejection"])(
    "reports an Options launch %s and keeps the popup open",
    async (outcome) => {
      const message = "設定ページを開けませんでした";
      if (outcome === "failure") {
        mocks.openOptionsPane.mockResolvedValueOnce(Result.fail(message));
      } else {
        mocks.openOptionsPane.mockRejectedValueOnce(new Error(message));
      }
      const close = vi
        .spyOn(dom.window, "close")
        .mockImplementation(() => undefined);
      const rootEl = dom.window.document.getElementById("root");
      if (!rootEl) {
        throw new Error("missing #root");
      }

      const root = createRoot(rootEl);
      try {
        await act(async () => {
          root.render(<PopupApp />);
          await flush(dom.window);
        });
        const settings = rootEl.querySelector<HTMLButtonElement>(
          'button[data-value="open-options"]'
        );
        await act(async () => {
          settings?.click();
          await flush(dom.window);
        });

        expect(dom.window.document.body.textContent).toContain(message);
        expect(close).not.toHaveBeenCalled();
      } finally {
        act(() => root.unmount());
        close.mockRestore();
      }
    }
  );

  it("selects a management pane in place on the options page", async () => {
    vi.unstubAllGlobals();
    dom = createPopupDom("chrome-extension://test/options.html#pane-settings");
    chromeStub = createPopupChromeStub();
    vi.stubGlobal("window", dom.window);
    vi.stubGlobal("document", dom.window.document);
    vi.stubGlobal("navigator", dom.window.navigator);
    vi.stubGlobal("chrome", chromeStub);

    const rootEl = dom.window.document.getElementById("root");
    if (!rootEl) {
      throw new Error("missing #root");
    }

    const root = createRoot(rootEl);
    await act(async () => {
      root.render(<PopupApp surface="options" />);
      await flush(dom.window);
    });

    const searchEnginesTab =
      dom.window.document.querySelector<HTMLButtonElement>(
        'aside.sidebar [role="tab"][data-value="pane-search-engines"]'
      );
    expect(searchEnginesTab).not.toBeNull();

    await act(async () => {
      searchEnginesTab?.click();
      await flush(dom.window);
    });

    expect(mocks.openOptionsPane).not.toHaveBeenCalled();
    expect(dom.window.location.hash).toBe("#pane-search-engines");
    expect(
      dom.window.document.querySelector('[data-pane="pane-search-engines"]')
    ).not.toBeNull();

    act(() => {
      root.unmount();
    });
  });

  it("opens Options with the Notion token focus from a popup without a token", async () => {
    const close = vi
      .spyOn(dom.window, "close")
      .mockImplementation(() => undefined);
    const rootEl = dom.window.document.getElementById("root");
    if (!rootEl) {
      throw new Error("missing #root");
    }
    chromeStub.runtime.sendMessage.mockImplementation((message, respond) => {
      const parsed = safeParse(NotionRequestSchema, message);
      respond(
        parsed.success && parsed.output.action === "notionReadForms"
          ? Result.succeed([])
          : { ok: true }
      );
    });
    dom.window.location.hash = "#pane-notion";
    const root = createRoot(rootEl);
    await act(async () => {
      root.render(<PopupApp />);
      await flush(dom.window);
    });
    const openSettings = Array.from(
      dom.window.document.querySelectorAll<HTMLButtonElement>(
        '[data-pane="pane-home"] button'
      )
    ).find((button) => button.textContent === "設定を開く");
    expect(openSettings?.textContent).toBe("設定を開く");
    await act(async () => {
      openSettings?.click();
      await flush(dom.window);
    });
    expect(mocks.openOptionsPane).toHaveBeenCalledWith("pane-notion", {
      focus: "notion-token",
      surface: "options",
    });
    expect(close).toHaveBeenCalled();
    act(() => {
      root.unmount();
    });
  });

  it("opens the Notion management pane in place on Options", async () => {
    const rootEl = dom.window.document.getElementById("root");
    if (!rootEl) {
      throw new Error("missing #root");
    }
    const root = createRoot(rootEl);
    await act(async () => {
      root.render(<PopupApp surface="options" />);
      await flush(dom.window);
    });
    const management = dom.window.document.querySelector<HTMLButtonElement>(
      'aside.sidebar [role="tab"][data-value="pane-notion"]'
    );
    await act(async () => {
      management?.click();
      await flush(dom.window);
    });
    expect(mocks.openOptionsPane).not.toHaveBeenCalled();
    expect(dom.window.location.hash).toBe("#pane-notion");
    expect(
      dom.window.document.querySelector('[data-testid="notion-token"]')
    ).not.toBeNull();
    act(() => {
      root.unmount();
    });
  });

  it("opens the form editor at the content section named in the Options hash", async () => {
    const rootEl = dom.window.document.getElementById("root");
    if (!rootEl) {
      throw new Error("missing #root");
    }
    const scrollIntoView = vi.fn<(this: Element) => void>();
    dom.window.HTMLElement.prototype.scrollIntoView = scrollIntoView;
    chromeStub.storage.local.get.mockImplementation((_keys, callback) => {
      callback?.({
        notionApiToken: "ntn_example_for_test",
        notionForms: [FORM],
      });
    });
    chromeStub.runtime.sendMessage.mockImplementation((message, respond) => {
      const parsed = safeParse(NotionRequestSchema, message);
      if (!parsed.success) {
        respond({ ok: true });
        return;
      }
      switch (parsed.output.action) {
        case "notionReadForms":
          respond(Result.succeed([FORM]));
          return;
        case "notionResolveDestinations":
          respond(
            Result.succeed(
              parsed.output.destinations.map((destination) => ({
                ...destination,
                connectionId: CONNECTION_ID,
                label: "記事一覧",
              }))
            )
          );
          return;
        case "notionGetDatabaseSchema":
          respond(Result.succeed(schema()));
          return;
        default:
          respond(Result.fail({ kind: "invalid-request" }));
      }
    });
    dom.window.location.hash = `#pane-notion?focus=notion-edit-form&form=${FORM.id}&section=content`;
    const root = createRoot(rootEl);
    await act(async () => {
      root.render(<PopupApp surface="options" />);
      await flush(dom.window);
    });
    const focused = dom.window.document.activeElement;
    expect(focused?.tagName).toBe("FIELDSET");
    expect(
      dom.window.document.getElementById(
        focused?.getAttribute("aria-labelledby") ?? ""
      )?.textContent
    ).toBe("本文");
    expect(scrollIntoView.mock.contexts.at(-1)).toBe(focused);
    act(() => {
      root.unmount();
    });
  });

  it("does not render a cross-surface rail item on the options page", async () => {
    const rootEl = dom.window.document.getElementById("root");
    if (!rootEl) {
      throw new Error("missing #root");
    }

    const root = createRoot(rootEl);
    await act(async () => {
      root.render(<PopupApp surface="options" />);
      await flush(dom.window);
    });

    expect(
      dom.window.document.querySelector(
        'aside.sidebar button[data-value="open-options"]'
      )
    ).toBeNull();

    act(() => {
      root.unmount();
    });
  });
});
