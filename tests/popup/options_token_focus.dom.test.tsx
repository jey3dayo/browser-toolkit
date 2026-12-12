import { Result } from "@praha/byethrow";
import type { JSDOM } from "jsdom";
import { act, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { safeParse } from "valibot";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OPENAI_MODELS } from "@/constants/models";
import { PopupApp } from "@/popup/App";
import {
  type UseSettingsState,
  useSettingsState,
} from "@/popup/panes/settings/useSettingsState";
import type { PopupPaneBaseProps } from "@/popup/panes/types";
import { createPopupRuntime } from "@/popup/runtime";
import { NotionRequestSchema } from "@/schemas/notion";
import { AI_TOKEN_PROVIDER_CHANGED } from "@/schemas/test-ai-token-response";
import { flush } from "../helpers/async";
import { inputValue } from "../helpers/forms";
import {
  createPopupChromeStub,
  type PopupChromeStub,
} from "../helpers/popupChromeStub";
import { createPopupDom } from "../helpers/popupDom";

(
  globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

function SettingsProbe(
  props: PopupPaneBaseProps & { observe: (state: UseSettingsState) => void }
): null {
  const state = useSettingsState(props);
  const { observe } = props;
  useEffect(() => observe(state), [observe, state]);
  return null;
}

describe("options surface token focus", () => {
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

  const renderOptions = async (): Promise<ReturnType<typeof createRoot>> => {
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
      await flush(dom.window);
    });
    return root;
  };

  const renderSettingsState = async () => {
    const runtime = createPopupRuntime();
    const rootElement = dom.window.document.getElementById("root");
    if (!rootElement) {
      throw new Error("missing #root");
    }
    const root = createRoot(rootElement);
    const states: UseSettingsState[] = [];
    const observe = (snapshot: UseSettingsState) => {
      states.push(snapshot);
    };
    await act(async () =>
      root.render(
        <SettingsProbe
          notify={{ error: vi.fn(), info: vi.fn(), success: vi.fn() }}
          observe={observe}
          runtime={runtime}
        />
      )
    );
    return {
      read: () => {
        const state = states.at(-1);
        if (!state) {
          throw new Error("missing settings state");
        }
        return state;
      },
      root,
    };
  };

  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("focuses the token input when the hash requests it", async () => {
    mountDom("chrome-extension://test/options.html#pane-settings?focus=token");
    const root = await renderOptions();

    const tokenInput = dom.window.document.querySelector<HTMLInputElement>(
      '[data-testid="ai-token"]'
    );
    expect(tokenInput).not.toBeNull();
    expect(dom.window.document.activeElement).toBe(tokenInput);

    act(() => {
      root.unmount();
    });
  });

  it("keeps the user's focus when settings finish loading", async () => {
    mountDom("chrome-extension://test/options.html#pane-settings?focus=token");
    const reads: ((data: unknown) => void)[] = [];
    chromeStub.storage.local.get.mockImplementation(
      (keys: string[], callback: (data: unknown) => void) => {
        if (keys.includes("aiProvider")) {
          reads.push(callback);
        } else {
          callback({});
        }
      }
    );
    const root = await renderOptions();
    const debug = dom.window.document.querySelector<HTMLButtonElement>(
      ".settings-pane .mbu-accordion-trigger"
    );
    const token = dom.window.document.querySelector<HTMLInputElement>(
      '[data-testid="ai-token"]'
    );
    expect(token?.disabled).toBe(true);
    expect(debug).not.toBeNull();
    await act(async () => {
      debug?.focus();
      reads[0]?.({ openaiApiToken: "dummy-openai" });
      await flush(dom.window);
    });

    expect(token?.disabled).toBe(false);
    expect(dom.window.document.activeElement).toBe(debug);
    act(() => root.unmount());
  });

  it("keeps AI controls disabled after a failed initial read until a retry succeeds", async () => {
    mountDom("chrome-extension://test/options.html#pane-settings?focus=token");
    const reads: ((data: unknown) => void)[] = [];
    chromeStub.storage.local.get.mockImplementation(
      (keys: string[], callback: (data: unknown) => void) => {
        if (keys.includes("aiProvider")) {
          reads.push(callback);
        } else {
          callback({});
        }
      }
    );
    const root = await renderOptions();
    const page = dom.window.document;
    const token = page.querySelector<HTMLInputElement>(
      '[data-testid="ai-token"]'
    );
    const clear = page.querySelector<HTMLButtonElement>(
      '[data-testid="token-clear"]'
    );
    const model = page.querySelector<HTMLButtonElement>(
      '[data-testid="ai-model"]'
    );
    const status = page.querySelector(
      '[data-section="provider"] [role="status"]'
    );
    const prompt = page.querySelector<HTMLTextAreaElement>(
      '[data-testid="custom-prompt"]'
    );
    const savePrompt = page.querySelector<HTMLButtonElement>(
      '[data-testid="prompt-save"]'
    );
    const clearPrompt = page.querySelector<HTMLButtonElement>(
      '[data-testid="prompt-clear"]'
    );
    const dark = page.querySelector<HTMLInputElement>(
      'input[name="theme"][value="dark"]'
    );
    expect(status?.textContent).toContain("AI設定を読み込み中");

    await act(async () => {
      chromeStub.runtime.lastError = { message: "dummy storage error" };
      reads[0]?.({});
      chromeStub.runtime.lastError = null;
      await flush(dom.window);
    });
    expect(status?.textContent).toContain(
      "端末に保存されたAI設定を読み込めませんでした"
    );
    expect(status?.textContent).not.toContain("dummy storage error");
    expect(token?.disabled).toBe(true);
    expect(clear?.disabled).toBe(true);
    expect(
      page.querySelector<HTMLButtonElement>('[data-testid="token-save"]')
        ?.disabled
    ).toBe(true);
    expect(
      page.querySelector<HTMLButtonElement>('[data-testid="token-test"]')
        ?.disabled
    ).toBe(true);
    expect(
      page.querySelector('[data-section="token"] .mbu-fieldset-legend')
        ?.textContent
    ).toBe("API トークン");
    expect(page.querySelector('input[name="aiProvider"]:checked')).toBeNull();
    expect(model?.disabled).toBe(true);
    expect(prompt?.disabled).toBe(true);
    expect(savePrompt?.disabled).toBe(true);
    expect(clearPrompt?.disabled).toBe(true);
    expect(dark?.disabled).toBe(true);
    const radio = page.querySelector<HTMLInputElement>(
      'input[name="aiProvider"][value="anthropic"]'
    );
    expect(radio?.disabled).toBe(true);
    await act(async () => {
      clear?.click();
      savePrompt?.click();
      clearPrompt?.click();
      dark?.click();
      prompt?.form?.dispatchEvent(
        new dom.window.Event("submit", { bubbles: true, cancelable: true })
      );
      await flush(dom.window);
    });
    expect(chromeStub.storage.local.remove).not.toHaveBeenCalled();
    expect(chromeStub.storage.local.set).not.toHaveBeenCalled();

    const retry = Array.from(
      page.querySelectorAll<HTMLButtonElement>(
        '[data-section="provider"] button'
      )
    ).find((button) => button.textContent === "再読み込み");
    expect(retry).toBeDefined();
    expect(page.activeElement).toBe(retry);
    await act(async () => {
      retry?.click();
      await flush(dom.window);
    });
    expect(status?.textContent).toContain("AI設定を読み込み中");
    expect(page.activeElement).toBe(retry);
    expect(retry?.getAttribute("aria-disabled")).toBe("true");
    expect(clear?.disabled).toBe(true);
    await act(async () => {
      chromeStub.runtime.lastError = { message: "dummy second failure" };
      reads[1]?.({});
      chromeStub.runtime.lastError = null;
      await flush(dom.window);
    });
    expect(status?.textContent).toContain(
      "端末に保存されたAI設定を読み込めませんでした"
    );
    expect(page.activeElement).toBe(retry);
    expect(retry?.getAttribute("aria-disabled")).toBeNull();
    expect(prompt?.disabled).toBe(true);
    await act(async () => retry?.click());
    await act(async () =>
      reads[2]?.({
        aiCustomPrompt: "保存済みの追加指示",
        aiProvider: "anthropic",
        anthropicApiToken: "dummy-restored",
        theme: "dark",
      })
    );

    expect(radio?.checked).toBe(true);
    expect(token?.disabled).toBe(false);
    expect(token?.value).toBe("dummy-restored");
    expect(page.activeElement).toBe(token);
    expect(prompt?.disabled).toBe(false);
    expect(prompt?.value).toBe("保存済みの追加指示");
    expect(dark?.checked).toBe(true);
    expect(status?.textContent).toBe("");
    act(() => root.unmount());
  });

  it("rejects direct settings writes in the hook until the first read succeeds", async () => {
    mountDom("chrome-extension://test/options.html#pane-settings");
    const reads: ((data: unknown) => void)[] = [];
    chromeStub.storage.local.get.mockImplementation(
      (_keys, callback: (data: unknown) => void) => reads.push(callback)
    );
    const { root, read } = await renderSettingsState();
    await act(async () => {
      chromeStub.runtime.lastError = { message: "dummy read failure" };
      reads[0]?.({});
      chromeStub.runtime.lastError = null;
      await flush(dom.window);
    });
    const state = read();
    expect(state.settingsStatus).toBe("loadFailed");
    await act(async () => {
      state.setCustomPrompt("dummy edit");
      await state.savePrompt();
      await state.clearPrompt();
      await state.saveTheme("dark");
      await state.saveToken();
      await state.clearToken();
      await state.testToken();
    });
    expect(read().customPrompt).toBe("");
    expect(chromeStub.storage.local.set).not.toHaveBeenCalled();
    expect(chromeStub.storage.local.remove).not.toHaveBeenCalled();
    expect(chromeStub.runtime.sendMessage).not.toHaveBeenCalled();
    act(() => root.unmount());
  });

  it("rejects direct provider, model, and token writes after a provider mismatch", async () => {
    mountDom("chrome-extension://test/options.html#pane-settings");
    chromeStub.runtime.sendMessage
      .mockImplementationOnce(
        (_request: unknown, respond: (data: unknown) => void) =>
          respond(Result.fail(AI_TOKEN_PROVIDER_CHANGED))
      )
      .mockImplementationOnce(
        (_request: unknown, respond: (data: unknown) => void) =>
          respond(Result.succeed({}))
      );
    const { root, read } = await renderSettingsState();
    const ready = read();
    expect(ready.settingsStatus).toBe("ready");

    await act(async () => ready.testToken());
    expect(read().providerMismatch).toBe(true);
    chromeStub.storage.local.get.mockClear();
    await act(async () => ready.changeProvider("anthropic"));
    expect(chromeStub.storage.local.get).not.toHaveBeenCalled();
    expect(read().provider).toBe("openai");
    await act(async () => ready.saveModel(OPENAI_MODELS.GPT_6_1_SOL));
    await act(async () => {
      await ready.saveToken();
      await ready.clearToken();
    });
    expect(chromeStub.storage.local.set).not.toHaveBeenCalled();
    expect(chromeStub.storage.local.remove).not.toHaveBeenCalled();

    await act(async () => read().testToken());
    expect(read().providerMismatch).toBe(false);
    await act(async () => ready.saveModel(OPENAI_MODELS.GPT_6_1_SOL));
    expect(chromeStub.storage.local.set).not.toHaveBeenCalled();

    await act(async () => read().changeProvider("anthropic"));
    expect(read().provider).toBe("anthropic");
    expect(read().model).toBeTruthy();
    expect(read().modelReloadRequired).toBe(false);

    await act(async () => read().reloadSettings());
    await act(async () => read().saveModel(OPENAI_MODELS.GPT_6_1_SOL));
    expect(chromeStub.storage.local.set).toHaveBeenCalledWith(
      { aiModel: OPENAI_MODELS.GPT_6_1_SOL },
      expect.any(Function)
    );
    act(() => root.unmount());
  });

  it.each(["different provider", "read failure"])(
    "checks the stored provider before writing a model: %s",
    async (outcome) => {
      mountDom("chrome-extension://test/options.html#pane-settings");
      const replies: ((response: unknown) => void)[] = [];
      chromeStub.runtime.sendMessage.mockImplementationOnce(
        (_request: unknown, reply: (response: unknown) => void) => {
          replies.push(reply);
        }
      );
      const { root, read } = await renderSettingsState();
      const actions: Promise<void>[] = [];
      act(() => {
        actions.push(read().testToken());
      });
      expect(read().connection.status).toBe("running");
      chromeStub.storage.local.get.mockImplementationOnce(
        (_keys: string[], reply: (data: unknown) => void) => {
          if (outcome === "read failure") {
            chromeStub.runtime.lastError = {
              message: "dummy provider read error",
            };
          }
          reply({ aiProvider: "anthropic" });
          chromeStub.runtime.lastError = null;
        }
      );

      await act(async () => read().saveModel(OPENAI_MODELS.GPT_6_1_SOL));
      expect(chromeStub.storage.local.get).toHaveBeenLastCalledWith(
        ["aiProvider"],
        expect.any(Function)
      );
      expect(chromeStub.storage.local.set).not.toHaveBeenCalled();
      expect(read().providerMismatch).toBe(outcome === "different provider");
      expect(read().modelSaveFailed).toBe(outcome === "read failure");
      await act(async () => {
        replies[0]?.(Result.succeed({}));
        await Promise.all(actions);
      });
      expect(read().connection.status).toBe("idle");
      act(() => root.unmount());
    }
  );

  it.each(["model", "provider"])(
    "rejects a pending %s write after a local provider change",
    async (target) => {
      mountDom("chrome-extension://test/options.html#pane-settings");
      type StorageListener = (
        changes: Record<string, chrome.storage.StorageChange>,
        area: string
      ) => void;
      const listeners = new Set<StorageListener>();
      vi.stubGlobal("chrome", {
        ...chromeStub,
        storage: {
          ...chromeStub.storage,
          onChanged: {
            addListener: (listener: StorageListener) => listeners.add(listener),
            removeListener: (listener: StorageListener) =>
              listeners.delete(listener),
          },
        },
      });
      const reads: ((response: unknown) => void)[] = [];
      const { root, read } = await renderSettingsState();
      chromeStub.storage.local.get.mockImplementationOnce(
        (_keys: string[], reply: (response: unknown) => void) =>
          reads.push(reply)
      );
      const emit = (area: string): void => {
        for (const listener of listeners) {
          listener(
            { aiProvider: { newValue: "anthropic", oldValue: "openai" } },
            area
          );
        }
      };

      const actions: Promise<void>[] = [];
      act(() => {
        actions.push(
          target === "model"
            ? read().saveModel(OPENAI_MODELS.GPT_6_1_SOL)
            : read().changeProvider("anthropic")
        );
      });
      expect(read().modelSaving).toBe(target === "model");
      await act(async () => emit("sync"));
      expect(read().providerMismatch).toBe(false);
      await act(async () => emit("local"));
      expect(read().providerMismatch).toBe(true);
      expect(read().modelReloadRequired).toBe(true);

      await act(async () => {
        reads[0]?.({ aiProvider: "openai" });
        await Promise.all(actions);
      });
      expect(chromeStub.storage.local.set).not.toHaveBeenCalled();
      expect(read().providerMismatch).toBe(true);
      expect(read().provider).toBe("openai");
      expect(read().modelSaving).toBe(false);
      act(() => root.unmount());
      expect(listeners.size).toBe(0);
    }
  );

  it.each(["signedOut", "failed"])(
    "focuses the ChatGPT action after the account state becomes %s",
    async (authStatus) => {
      mountDom(
        "chrome-extension://test/options.html#pane-settings?focus=token"
      );
      const authReads: ((response: unknown) => void)[] = [];
      chromeStub.storage.local.get.mockImplementation(
        (keys: string[], callback: (data: unknown) => void) => {
          callback(
            keys.includes("aiProvider") ? { aiProvider: "chatgpt" } : {}
          );
        }
      );
      chromeStub.runtime.sendMessage.mockImplementation(
        (request: unknown, callback: (response: unknown) => void) => {
          if (
            typeof request === "object" &&
            request !== null &&
            "action" in request &&
            request.action === "chatgptAuthState"
          ) {
            authReads.push(callback);
          } else {
            callback({});
          }
        }
      );
      const root = await renderOptions();
      const page = dom.window.document;
      const signIn = page.querySelector<HTMLButtonElement>(
        '[data-testid="chatgpt-sign-in"]'
      );
      expect(signIn?.disabled).toBe(true);
      expect(page.activeElement).not.toBe(signIn);

      await act(async () =>
        authReads[0]?.(
          Result.succeed({
            email: null,
            errorMessage: null,
            status: authStatus,
          })
        )
      );

      expect(signIn?.disabled).toBe(false);
      expect(page.activeElement).toBe(signIn);
      act(() => root.unmount());
    }
  );

  it.each([
    { focus: "notion-token", selector: '[data-testid="notion-token"]' },
    { focus: "notion-forms", selector: '[data-testid="notion-forms"]' },
  ])(
    "focuses $focus directly from the initial hash",
    async ({ focus, selector }) => {
      mountDom(
        `chrome-extension://test/options.html#pane-settings?focus=${focus}`
      );
      const root = await renderOptions();
      expect(dom.window.document.activeElement).toBe(
        dom.window.document.querySelector(
          `[data-pane="pane-notion"] ${selector}`
        )
      );
      act(() => {
        root.unmount();
      });
    }
  );

  it.each([
    { focus: "notion-token", selector: '[data-testid="notion-token"]' },
    { focus: "notion-forms", selector: '[data-testid="notion-forms"]' },
  ])(
    "moves focus for the old $focus hash after the pane is rendered",
    async ({ focus, selector }) => {
      mountDom(
        "chrome-extension://test/options.html#pane-settings?focus=token"
      );
      const root = await renderOptions();
      await act(async () => {
        dom.window.location.hash = `#pane-settings?focus=${focus}`;
        await flush(dom.window);
      });
      expect(dom.window.document.activeElement).toBe(
        dom.window.document.querySelector(
          `[data-pane="pane-notion"] ${selector}`
        )
      );
      act(() => {
        root.unmount();
      });
    }
  );

  it("focuses the new-form heading and protects edits when leaving the pane", async () => {
    mountDom(
      "chrome-extension://test/options.html#pane-notion?focus=notion-new-form"
    );
    chromeStub.storage.local.get.mockImplementation((_keys, callback) => {
      callback({ notionApiToken: "ntn_example_for_test" });
    });
    const destination = {
      databaseId: "295ea6a4-eaa8-4aac-836e-70f58b27a4a4",
      dataSourceId: "7a0f31ae-5cca-42d9-9ef5-0235c21b9508",
      label: "記事一覧",
    };
    chromeStub.runtime.sendMessage.mockImplementation((message, respond) => {
      const parsed = safeParse(NotionRequestSchema, message);
      switch (parsed.success ? parsed.output.action : null) {
        case "notionReadForms":
          respond(Result.succeed([]));
          break;
        case "notionListDatabases":
          respond(
            Result.succeed({ incomplete: false, options: [destination] })
          );
          break;
        case "notionResolveDestinations":
          respond(
            Result.succeed([{ ...destination, connectionId: "a".repeat(64) }])
          );
          break;
        case "notionGetDatabaseSchema":
          respond(
            Result.succeed({
              ...destination,
              properties: [{ id: "title", name: "Title", type: "title" }],
            })
          );
          break;
        default:
          respond({ ok: true });
      }
    });
    const root = await renderOptions();
    const pane = dom.window.document.querySelector('[data-pane="pane-notion"]');
    const heading = pane?.querySelector("h2");
    expect(heading?.textContent).toBe("新規フォーム");
    expect(dom.window.document.activeElement).toBe(heading);

    const picker = [...(pane?.querySelectorAll("button") ?? [])].find(
      (button) => button.textContent === "既存 DB を接続"
    );
    expect(picker).toBeDefined();
    await act(async () => {
      picker?.click();
      await flush(dom.window);
    });
    const candidate = pane?.querySelector<HTMLElement>('[role="option"]');
    expect(candidate?.textContent).toBe("記事一覧");
    await act(async () => {
      candidate?.click();
      await flush(dom.window);
    });
    await act(async () => {
      pane
        ?.querySelector<HTMLButtonElement>('[aria-label="「Title」の値の編集"]')
        ?.click();
      await flush(dom.window);
    });
    await act(async () => {
      [...(pane?.querySelectorAll<HTMLButtonElement>("button") ?? [])]
        .find((button) => button.textContent === "取得できないときの値を設定")
        ?.click();
      await flush(dom.window);
    });
    const title = [
      ...(pane?.querySelectorAll<HTMLLabelElement>("label") ?? []),
    ].find(
      (label) => label.textContent === "取得できない場合のタイトル"
    )?.control;
    if (!(title instanceof dom.window.HTMLInputElement)) {
      throw new Error("Missing title fallback field");
    }
    const settingsTab = dom.window.document.querySelector<HTMLButtonElement>(
      '[role="tab"][data-value="pane-settings"]'
    );
    expect(settingsTab).not.toBeNull();
    await act(async () => {
      title.focus();
      inputValue(dom.window, title, "編集中");
      await flush(dom.window);
    });
    await act(async () => {
      dom.window.location.hash = "#pane-actions?focus=token";
      dom.window.dispatchEvent(new dom.window.HashChangeEvent("hashchange"));
      await flush(dom.window);
    });
    let dialog = dom.window.document.querySelector('[role="dialog"]');
    expect(dialog?.textContent).toContain("操作を取り消す");
    const keepEditing = dialog?.querySelector("button");
    expect(keepEditing?.textContent).toBe("操作を取り消す");
    await act(async () => {
      keepEditing?.click();
      await flush(dom.window);
    });
    expect(dom.window.location.hash).toBe("#pane-notion");
    expect(title.value).toBe("編集中");
    expect(dom.window.document.activeElement).toBe(title);
    await act(async () => {
      settingsTab?.click();
      await flush(dom.window);
    });
    dialog = dom.window.document.querySelector('[role="dialog"]');
    const discard = dialog?.querySelector("button:last-child");
    expect(discard?.textContent).toBe("入力を破棄して続ける");
    await act(async () => {
      discard?.click();
      await flush(dom.window);
    });
    expect(dom.window.location.hash).toBe("#pane-settings");
    act(() => root.unmount());
  });

  it("leaves focus alone without the focus parameter", async () => {
    mountDom("chrome-extension://test/options.html#pane-settings");
    const root = await renderOptions();

    const tokenInput = dom.window.document.querySelector<HTMLInputElement>(
      '[data-testid="ai-token"]'
    );
    expect(tokenInput).not.toBeNull();
    expect(dom.window.document.activeElement).not.toBe(tokenInput);

    act(() => {
      root.unmount();
    });
  });
});
