import type { JSDOM } from "jsdom";
import { act, type ComponentProps, createElement } from "react";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vite-plus/test";
import { CONTEXT_MENU_ACTION_PREFIX } from "@/background/context_menu_ids";
import type { SortableList } from "@/components/SortableList";
import type { ContextAction } from "@/context_actions";
import { flush } from "../helpers/async";
import { createChromeStub } from "../helpers/chromeStub";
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

const sortable = vi.hoisted<{ reorder?: () => void }>(() => ({}));

vi.mock("@/components/SortableList", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/components/SortableList")>();
  return {
    SortableList: (
      props: ComponentProps<typeof SortableList<ContextAction>>
    ) => {
      sortable.reorder = () => props.onReorder(props.items.toReversed());
      return createElement(actual.SortableList<ContextAction>, props);
    },
  };
});

describe("popup Actions pane: editor", () => {
  let dom: JSDOM;
  let chromeStub: PopupChromeStub;
  let storedActions: ContextAction[];

  beforeEach(async () => {
    vi.resetModules();

    dom = createPopupDom();
    chromeStub = createPopupChromeStub();
    storedActions = [
      { id: "custom:one", kind: "text", prompt: "{{text}}", title: "テスト" },
      { id: "custom:two", kind: "text", prompt: "{{url}}", title: "別の操作" },
    ];

    chromeStub.storage.sync.get.mockImplementation(
      (keys: string[], callback: (items: unknown) => void) => {
        chromeStub.runtime.lastError = null;
        const keyList = Array.isArray(keys) ? keys : [String(keys)];
        if (keyList.includes("contextActions")) {
          callback({ contextActions: storedActions });
          return;
        }
        callback({});
      }
    );

    chromeStub.storage.sync.set.mockImplementation(
      (items: { contextActions?: ContextAction[] }, callback: () => void) => {
        if (items.contextActions) {
          storedActions = items.contextActions;
        }
        chromeStub.runtime.lastError = null;
        callback();
      }
    );

    chromeStub.storage.local.get.mockImplementation(
      (keys: string[], callback: (items: unknown) => void) => {
        chromeStub.runtime.lastError = null;
        const keyList = Array.isArray(keys) ? keys : [String(keys)];
        if (keyList.includes("openaiApiToken")) {
          callback({ openaiApiToken: "sk-test" });
          return;
        }
        callback({});
      }
    );

    chromeStub.tabs.query.mockImplementation(
      (_queryInfo: unknown, callback: (tabs: unknown[]) => void) => {
        chromeStub.runtime.lastError = null;
        callback([{ id: 1 }]);
      }
    );

    chromeStub.runtime.sendMessage.mockImplementation(
      (_message: unknown, callback: (resp: unknown) => void) => {
        chromeStub.runtime.lastError = null;
        callback({ ok: true });
      }
    );

    vi.stubGlobal("window", dom.window);
    vi.stubGlobal("document", dom.window.document);
    vi.stubGlobal("navigator", dom.window.navigator);
    vi.stubGlobal("chrome", chromeStub);
    registerPopupTestHooks();

    await act(async () => {
      await import("@/popup.ts");
      await flush(dom.window);
    });
  });

  afterEach(async () => {
    await act(async () => {
      cleanupPopupTestHooks();
      await flush(dom.window);
    });
    vi.unstubAllGlobals();
  });

  function holdNextActionSave(): () => void {
    const storageSet = chromeStub.storage.sync.set;
    const write = storageSet.getMockImplementation();
    const release = Promise.withResolvers<void>();
    storageSet.mockImplementationOnce(async (...args: unknown[]) => {
      await release.promise;
      write?.(...args);
    });
    return release.resolve;
  }

  function editorControl<T extends HTMLElement>(id: string): T {
    const control = dom.window.document.querySelector<T>(
      `[data-testid="${id}"]`
    );
    if (!control) {
      throw new Error(`Missing editor control: ${id}`);
    }
    return control;
  }

  it("saves a new action once when Save is clicked again during its write", async () => {
    const save = editorControl<HTMLButtonElement>("action-editor-save");
    const title = editorControl<HTMLInputElement>("action-editor-title");
    const prompt = editorControl<HTMLTextAreaElement>("action-editor-prompt");
    const finishSave = holdNextActionSave();

    await act(async () => {
      inputValue(dom.window, title, "最初のアクション");
      inputValue(dom.window, prompt, "{{text}} を確認");
      save.click();
      await flush(dom.window);
    });
    await act(async () => {
      save.click();
      await flush(dom.window);
    });

    expect(storedActions.map((action) => action.id)).toEqual([
      "custom:one",
      "custom:two",
    ]);
    expect(save.disabled).toBe(true);

    await act(async () => {
      finishSave();
      await flush(dom.window);
    });

    const created = storedActions.find(
      (action) => action.title === "最初のアクション"
    );
    expect(created).toBeDefined();
    expect(save.disabled).toBe(false);
    await act(async () => {
      inputValue(dom.window, title, "保存後に編集");
      save.click();
      await flush(dom.window);
    });

    expect(storedActions).toHaveLength(3);
    expect(storedActions.at(-1)).toEqual({
      ...created,
      title: "保存後に編集",
    });
  });

  it("keeps Clear disabled during save and saves the next draft separately", async () => {
    const save = editorControl<HTMLButtonElement>("action-editor-save");
    const clear = editorControl<HTMLButtonElement>("action-editor-clear");
    const select = editorControl<HTMLButtonElement>("action-editor-select");
    const title = editorControl<HTMLInputElement>("action-editor-title");
    const prompt = editorControl<HTMLTextAreaElement>("action-editor-prompt");
    const finishSave = holdNextActionSave();

    await act(async () => {
      inputValue(dom.window, title, "先に作成");
      inputValue(dom.window, prompt, "先のプロンプト");
      save.click();
      await flush(dom.window);
    });
    await act(async () => {
      clear.click();
      await flush(dom.window);
    });

    expect(title.value).toBe("先に作成");
    expect(prompt.value).toBe("先のプロンプト");
    expect(
      [clear, select, title, prompt].every((control) => control.disabled)
    ).toBe(true);

    await act(async () => {
      finishSave();
      await flush(dom.window);
    });
    await act(async () => {
      clear.click();
      await flush(dom.window);
    });
    await act(async () => {
      inputValue(dom.window, title, "後で作成");
      inputValue(dom.window, prompt, "後のプロンプト");
      save.click();
      await flush(dom.window);
    });

    expect(storedActions.slice(2)).toEqual([
      expect.objectContaining({ prompt: "先のプロンプト", title: "先に作成" }),
      expect.objectContaining({ prompt: "後のプロンプト", title: "後で作成" }),
    ]);
    expect(new Set(storedActions.map((action) => action.id)).size).toBe(4);
  });

  it("creates a new action and persists to sync storage", async () => {
    const title = dom.window.document.querySelector<HTMLInputElement>(
      '[data-testid="action-editor-title"]'
    );
    const prompt = dom.window.document.querySelector<HTMLTextAreaElement>(
      '[data-testid="action-editor-prompt"]'
    );
    const save = dom.window.document.querySelector<HTMLButtonElement>(
      '[data-testid="action-editor-save"]'
    );

    expect(title).not.toBeNull();
    expect(prompt).not.toBeNull();
    expect(save).not.toBeNull();

    await act(async () => {
      inputValue(dom.window, title as HTMLInputElement, "カスタム");
      inputValue(dom.window, prompt as HTMLTextAreaElement, "{{text}}");
      save?.click();
      await flush(dom.window);
    });

    const setCalls = chromeStub.storage.sync.set.mock.calls;
    expect(setCalls.length).toBeGreaterThan(0);
    expect(setCalls.at(-1)?.[0]).toEqual(
      expect.objectContaining({
        contextActions: expect.arrayContaining([
          expect.objectContaining({ kind: "text", title: "カスタム" }),
        ]),
      })
    );

    expect(dom.window.document.body.textContent).toContain("カスタム");
  });

  it("keeps a failed new draft and adds one action to the list and menu on retry", async () => {
    const { document } = dom.window;
    const title = document.querySelector<HTMLInputElement>(
      '[data-testid="action-editor-title"]'
    );
    const prompt = document.querySelector<HTMLTextAreaElement>(
      '[data-testid="action-editor-prompt"]'
    );
    const save = document.querySelector<HTMLButtonElement>(
      '[data-testid="action-editor-save"]'
    );
    if (!(title && prompt && save)) {
      throw new Error("Action editor is missing");
    }

    await act(async () => {
      inputValue(dom.window, title, "再試行アクション");
      inputValue(dom.window, prompt, "{{title}} を要約");
      await flush(dom.window);
    });

    chromeStub.storage.sync.set.mockImplementationOnce(
      (_items: unknown, callback: () => void) => {
        chromeStub.runtime.lastError = { message: "Save failed" };
        callback();
        chromeStub.runtime.lastError = null;
      }
    );
    await act(async () => {
      save.click();
      await flush(dom.window);
    });

    expect(title.value).toBe("再試行アクション");
    expect(prompt.value).toBe("{{title}} を要約");
    expect(document.body.textContent).toContain("保存に失敗しました");
    expect(storedActions).toHaveLength(2);
    expect(
      document.querySelector<HTMLButtonElement>(
        '[data-testid="action-editor-delete"]'
      )?.disabled
    ).toBe(true);

    await act(async () => {
      save.click();
      await flush(dom.window);
    });

    const added = storedActions.filter(
      (action) => action.title === "再試行アクション"
    );
    expect(added).toEqual([
      expect.objectContaining({ kind: "text", prompt: "{{title}} を要約" }),
    ]);
    expect(
      document.querySelectorAll(`button[data-action-id="${added[0].id}"]`)
    ).toHaveLength(1);
    expect(
      document.querySelector('[data-testid="action-editor-select"]')
        ?.textContent
    ).toContain("再試行アクション");

    const backgroundChrome = createChromeStub();
    backgroundChrome.storage.sync.get = chromeStub.storage.sync.get;
    const { refreshContextMenus } = await import(
      "@/background/context_menu_registry"
    );
    vi.stubGlobal("chrome", backgroundChrome);
    try {
      expect(await refreshContextMenus()).toBe(true);
      const menuItems = backgroundChrome.contextMenus.create.mock.calls.filter(
        ([options]) => options.title === "再試行アクション"
      );
      expect(menuItems).toEqual([
        [
          expect.objectContaining({
            id: `${CONTEXT_MENU_ACTION_PREFIX}${added[0].id}`,
          }),
          expect.any(Function),
        ],
      ]);
    } finally {
      vi.stubGlobal("chrome", chromeStub);
    }
  });

  it("keeps the selected action and its draft when reordering", async () => {
    const { document } = dom.window;
    const selector = document.querySelector<HTMLButtonElement>(
      '[data-testid="action-editor-select"]'
    );
    const prompt = document.querySelector<HTMLTextAreaElement>(
      '[data-testid="action-editor-prompt"]'
    );
    if (!(selector && prompt)) {
      throw new Error("Action editor is missing");
    }

    await act(async () => {
      await selectBaseUiOption(dom.window, selector, "テスト");
      inputValue(dom.window, prompt, "編集中のプロンプト");
      await flush(dom.window);
    });
    await act(async () => {
      sortable.reorder?.();
      await flush(dom.window);
    });

    expect(storedActions.map((action) => action.id)).toEqual([
      "custom:two",
      "custom:one",
    ]);
    expect(storedActions[1].prompt).toBe("{{text}}");
    expect(selector.textContent).toContain("テスト");
    expect(prompt.value).toBe("編集中のプロンプト");
  });

  it.each([
    {
      kind: "event",
      message: "タイトルを入力してください",
      prompt: "",
      title: "  ",
    },
    {
      kind: "text",
      message: "プロンプトを入力してください",
      prompt: "  ",
      title: "イベント抽出",
    },
    { kind: "event", message: null, prompt: "", title: "イベント抽出" },
  ])(
    "validates titles and prompts before saving a $kind action (error: $message)",
    async ({ kind, prompt, title, message }) => {
      const kindButton = Array.from(
        editorControl("action-editor-kind").querySelectorAll("button")
      ).find((button) => button.textContent?.trim() === kind);
      if (!kindButton) {
        throw new Error(`Missing action kind: ${kind}`);
      }
      const save = editorControl<HTMLButtonElement>("action-editor-save");
      const titleInput = editorControl<HTMLInputElement>("action-editor-title");
      const promptInput = editorControl<HTMLTextAreaElement>(
        "action-editor-prompt"
      );

      await act(async () => {
        if (kindButton.getAttribute("aria-pressed") !== "true") {
          kindButton.click();
        }
        inputValue(dom.window, titleInput, title);
        inputValue(dom.window, promptInput, prompt);
        await flush(dom.window);
      });
      await act(async () => {
        save.click();
        await flush(dom.window);
      });

      if (message) {
        expect(chromeStub.storage.sync.set).not.toHaveBeenCalled();
        expect(dom.window.document.body.textContent).toContain(message);
      } else {
        expect(storedActions).toContainEqual(
          expect.objectContaining({ kind, prompt, title })
        );
      }
    }
  );

  it.each([
    { message: "並び替えの保存に失敗しました", operation: "reorder" },
    { message: "削除に失敗しました", operation: "delete" },
  ])(
    "keeps the visible actions in place after a failed $operation",
    async ({ operation, message }) => {
      await act(async () => {
        await selectBaseUiOption(
          dom.window,
          editorControl("action-editor-select"),
          "テスト"
        );
        await flush(dom.window);
      });
      chromeStub.storage.sync.set.mockImplementationOnce(
        (_items: unknown, callback: () => void) => {
          chromeStub.runtime.lastError = { message: "Save failed" };
          callback();
          chromeStub.runtime.lastError = null;
        }
      );

      await act(async () => {
        if (operation === "reorder") {
          sortable.reorder?.();
        } else {
          editorControl<HTMLButtonElement>("action-editor-delete").click();
        }
        await flush(dom.window);
      });

      const buttons = dom.window.document.querySelectorAll(
        "button[data-action-id]"
      );
      expect(
        Array.from(buttons, (button) => button.getAttribute("data-action-id"))
      ).toEqual(["custom:one", "custom:two"]);
      expect(dom.window.document.body.textContent).toContain(message);
    }
  );

  it("edits an existing action and persists changes", async () => {
    const selector = dom.window.document.querySelector<HTMLButtonElement>(
      '[data-testid="action-editor-select"]'
    );
    const title = dom.window.document.querySelector<HTMLInputElement>(
      '[data-testid="action-editor-title"]'
    );
    const save = dom.window.document.querySelector<HTMLButtonElement>(
      '[data-testid="action-editor-save"]'
    );

    expect(selector).not.toBeNull();
    expect(title).not.toBeNull();

    await act(async () => {
      await selectBaseUiOption(
        dom.window,
        selector as HTMLButtonElement,
        "テスト"
      );
      inputValue(dom.window, title as HTMLInputElement, "テスト更新");
      save?.click();
      await flush(dom.window);
    });

    expect(chromeStub.storage.sync.set).toHaveBeenCalledWith(
      expect.objectContaining({
        contextActions: expect.arrayContaining([
          expect.objectContaining({ id: "custom:one", title: "テスト更新" }),
        ]),
      }),
      expect.any(Function)
    );

    const button = dom.window.document.querySelector(
      'button[data-action-id="custom:one"]'
    );
    expect(button?.textContent).toContain("テスト更新");
  });

  it("deletes an existing action and removes it from the list", async () => {
    const selector = dom.window.document.querySelector<HTMLButtonElement>(
      '[data-testid="action-editor-select"]'
    );
    const deleteButton = dom.window.document.querySelector<HTMLButtonElement>(
      '[data-testid="action-editor-delete"]'
    );

    expect(selector).not.toBeNull();
    expect(deleteButton).not.toBeNull();

    await act(async () => {
      await selectBaseUiOption(
        dom.window,
        selector as HTMLButtonElement,
        "テスト"
      );
      deleteButton?.click();
      await flush(dom.window);
    });

    const button = dom.window.document.querySelector(
      'button[data-action-id="custom:one"]'
    );
    expect(button).toBeNull();
  });

  it("resets actions to defaults and persists them", async () => {
    const resetButton = dom.window.document.querySelector<HTMLButtonElement>(
      '[data-testid="action-editor-reset"]'
    );
    expect(resetButton).not.toBeNull();

    await act(async () => {
      resetButton?.click();
      await flush(dom.window);
    });

    expect(chromeStub.storage.sync.set).toHaveBeenCalledWith(
      expect.objectContaining({ contextActions: expect.any(Array) }),
      expect.any(Function)
    );

    expect(dom.window.document.body.textContent).toContain("要約");
  });
});
