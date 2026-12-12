import { Result } from "@praha/byethrow";
import type { JSDOM } from "jsdom";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ANTHROPIC_MODELS,
  DEFAULT_OPENAI_MODEL,
  OPENAI_MODELS,
  ZAI_MODELS,
} from "@/constants/models";
import { createPopupStorage } from "@/popup/runtime_storage";
import { NOTION_PROTOCOL_VERSION } from "@/schemas/notion";
import { AI_TOKEN_PROVIDER_CHANGED } from "@/schemas/test-ai-token-response";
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

const POPUP_IMPORT_HOOK_TIMEOUT_MS = 30_000;

type StorageListener = (
  changes: Record<string, chrome.storage.StorageChange>,
  areaName: string
) => void;

describe("popup Settings pane", () => {
  let dom: JSDOM;
  let chromeStub: PopupChromeStub;
  let storageListeners: Set<StorageListener>;

  function aiControl<T extends HTMLElement>(selector: string): T {
    const element = dom.window.document.querySelector<T>(selector);
    if (!element) {
      throw new Error(`missing settings control: ${selector}`);
    }
    return element;
  }

  beforeEach(async () => {
    vi.resetModules();

    dom = createPopupDom("chrome-extension://test/options.html#pane-settings");
    chromeStub = createPopupChromeStub();

    chromeStub.storage.local.get.mockImplementation(
      (keys: string[], callback: (items: unknown) => void) => {
        chromeStub.runtime.lastError = null;
        const keyList = Array.isArray(keys) ? keys : [String(keys)];
        const items: Record<string, unknown> = {};
        if (keyList.includes("openaiApiToken")) {
          items.openaiApiToken = "sk-existing";
        }
        if (keyList.includes("openaiCustomPrompt")) {
          items.openaiCustomPrompt = "prompt";
        }
        if (keyList.includes("openaiModel")) {
          items.openaiModel = "gpt-5.2";
        }
        callback(items);
      }
    );

    chromeStub.runtime.sendMessage.mockImplementation(
      (message: unknown, callback: (resp: unknown) => void) => {
        chromeStub.runtime.lastError = null;
        const { action } = message as { action?: unknown };
        if (action === "testAiToken" || action === "testOpenAiToken") {
          callback({ ok: true });
          return;
        }
        callback({ ok: true });
      }
    );

    vi.stubGlobal("window", dom.window);
    vi.stubGlobal("document", dom.window.document);
    vi.stubGlobal("navigator", dom.window.navigator);
    storageListeners = new Set();
    vi.stubGlobal("chrome", {
      ...chromeStub,
      storage: {
        ...chromeStub.storage,
        onChanged: {
          addListener: (listener: StorageListener) =>
            storageListeners.add(listener),
          removeListener: (listener: StorageListener) =>
            storageListeners.delete(listener),
        },
      },
    });
    registerPopupTestHooks();

    await act(async () => {
      await import("@/options.ts");
      await flush(dom.window);
    });
  }, POPUP_IMPORT_HOOK_TIMEOUT_MS);

  afterEach(async () => {
    await act(async () => {
      cleanupPopupTestHooks();
      await flush(dom.window);
    });
    vi.unstubAllGlobals();
  });

  it("keeps Notion management out of general settings", () => {
    const overview = dom.window.document.querySelector<HTMLElement>(
      '[data-testid="settings-overview"]'
    );
    expect(overview).not.toBeNull();
    expect(overview?.classList.contains("settings-pane-overview")).toBe(true);
    expect(overview?.textContent).toContain("この端末のみ");

    const cards = Array.from(
      dom.window.document.querySelectorAll<HTMLElement>(
        '[data-testid="settings-card"]'
      )
    );
    expect(
      cards.every((card) => card.classList.contains("settings-pane-card"))
    ).toBe(true);
    expect(cards.map((card) => card.dataset.section)).toEqual([
      "provider",
      "token",
      "model",
      "prompt",
      "theme",
    ]);
    expect(cards.at(-1)?.nextElementSibling?.textContent).toContain("デバッグ");
    expect(
      dom.window.document.querySelector('[data-testid="notion-token"]')
    ).toBeNull();
  });

  it("saves the trimmed Notion token and ignores a connection response after an edit", async () => {
    await act(async () => {
      dom.window.location.hash = "#pane-notion";
      await flush(dom.window);
    });
    const card = dom.window.document.querySelector('[data-pane="pane-notion"]');
    const token = card?.querySelector<HTMLInputElement>(
      '[data-testid="notion-token"]'
    );
    const buttons = Array.from(
      card?.querySelectorAll<HTMLButtonElement>("button") ?? []
    );
    const save = buttons.find((button) => button.textContent === "保存");
    const test = buttons.find((button) => button.textContent === "接続テスト");
    if (!(token && save && test)) {
      throw new Error("missing Notion token controls");
    }
    const oldGet = chromeStub.storage.local.get.getMockImplementation();
    let saved: unknown;
    const callbacks: ((response: unknown) => void)[] = [];
    chromeStub.storage.local.set.mockImplementation(
      (items: Record<string, unknown>, callback: () => void) => {
        saved = items.notionApiToken;
        callback();
      }
    );
    chromeStub.storage.local.get.mockImplementation(
      (keys: string[], callback: (items: unknown) => void) => {
        if (keys.includes("notionApiToken")) {
          callback({ notionApiToken: saved });
          return;
        }
        oldGet?.(keys, callback);
      }
    );
    chromeStub.runtime.sendMessage.mockImplementation(
      (request: unknown, callback: (response: unknown) => void) => {
        if (
          JSON.stringify(request) ===
          JSON.stringify({
            action: "notionReadForms",
            version: NOTION_PROTOCOL_VERSION,
          })
        ) {
          callback(Result.succeed([]));
          return;
        }
        expect(request).toEqual({
          action: "notionTestConnection",
          version: NOTION_PROTOCOL_VERSION,
        });
        callbacks.push(callback);
      }
    );

    const deleteButtons = () =>
      Array.from(card?.querySelectorAll("button") ?? []).filter(
        (button) => button.textContent === "削除"
      );
    const saveFirst = "変更したトークンを先に保存してください。";

    expect(token.type).toBe("password");
    expect(
      Array.from(card?.querySelectorAll("a") ?? []).map((link) => link.href)
    ).toEqual([
      "https://www.notion.com/ja/help/create-integrations-with-the-notion-api",
      "https://www.notion.com/ja/help/add-and-manage-connections-with-the-api",
    ]);
    expect(deleteButtons()).toHaveLength(0);
    await act(async () => {
      inputValue(dom.window, token, "  ntn_dummy  ");
      await flush(dom.window);
    });
    expect(test.disabled).toBe(true);
    expect(card?.textContent).not.toContain(saveFirst);
    expect(deleteButtons()).toHaveLength(0);

    await act(async () => {
      save.click();
      await flush(dom.window);
    });
    expect(saved).toBe("ntn_dummy");
    expect(test.disabled).toBe(false);
    expect(deleteButtons()).toHaveLength(1);

    await act(async () => {
      test.click();
      await flush(dom.window);
    });
    expect(card?.textContent).toContain("接続を確認中");
    await act(async () => {
      inputValue(dom.window, token, "ntn_other");
      callbacks[0]?.(
        Result.succeed({
          botId: "55ebfb63-8350-4f6a-ae53-f9a35a07c42e",
          name: "Old Bot",
        })
      );
      await flush(dom.window);
    });
    expect(test.disabled).toBe(true);
    expect(card?.textContent).not.toContain("Old Bot");
    expect(card?.textContent).toContain(saveFirst);
  });

  it("keeps Notion storage out of the web preview fallback", async () => {
    const preview = createPopupDom("https://example.test/");
    vi.stubGlobal("window", preview.window);
    try {
      const storage = createPopupStorage(false);
      expect(
        await storage.storageLocalSet({ openaiApiToken: "preview-ai" })
      ).toEqual(Result.succeed());
      expect(
        preview.window.localStorage.getItem("mbu:popup:local:openaiApiToken")
      ).toBe('"preview-ai"');
      const result = await storage.storageLocalSet({
        notionApiToken: "ntn_preview",
      });
      expect(Result.isFailure(result)).toBe(true);
      expect(
        preview.window.localStorage.getItem("mbu:popup:local:notionApiToken")
      ).toBeNull();
    } finally {
      vi.stubGlobal("window", dom.window);
      preview.window.close();
    }
  });

  it("toggles token visibility without changing the token value", async () => {
    const token = dom.window.document.querySelector<HTMLInputElement>(
      '[data-testid="ai-token"]'
    );
    const toggle = dom.window.document.querySelector<HTMLButtonElement>(
      '[data-testid="token-visible"]'
    );
    expect(token).not.toBeNull();
    expect(toggle).not.toBeNull();

    expect(token?.type).toBe("password");
    expect(token?.value).toBe("sk-existing");

    await act(async () => {
      toggle?.click();
      await flush(dom.window);
    });

    expect(token?.type).toBe("text");
    expect(token?.value).toBe("sk-existing");
  });

  it("saves and clears the token using local storage", async () => {
    const token = dom.window.document.querySelector<HTMLInputElement>(
      '[data-testid="ai-token"]'
    );
    const save = dom.window.document.querySelector<HTMLButtonElement>(
      '[data-testid="token-save"]'
    );
    const clear = dom.window.document.querySelector<HTMLButtonElement>(
      '[data-testid="token-clear"]'
    );

    await act(async () => {
      inputValue(dom.window, token as HTMLInputElement, "sk-new");
      save?.click();
      await flush(dom.window);
    });

    expect(chromeStub.storage.local.set).toHaveBeenCalledWith(
      expect.objectContaining({ openaiApiToken: "sk-new" }),
      expect.any(Function)
    );

    await act(async () => {
      clear?.click();
      await flush(dom.window);
    });

    expect(chromeStub.storage.local.remove).toHaveBeenCalledWith(
      "openaiApiToken",
      expect.any(Function)
    );
  });

  it("groups token actions into primary and danger containers", () => {
    const primaryActions = dom.window.document.querySelector<HTMLElement>(
      '[data-testid="token-primary-actions"]'
    );
    const dangerActions = dom.window.document.querySelector<HTMLElement>(
      '[data-testid="token-danger-actions"]'
    );

    expect(primaryActions).not.toBeNull();
    expect(
      Array.from(
        primaryActions?.querySelectorAll<HTMLButtonElement>(
          ":scope > button"
        ) ?? []
      ).map((button) => button.dataset.testid)
    ).toEqual(["token-save", "token-test"]);
    expect(dangerActions).not.toBeNull();
    expect(dangerActions?.parentElement).toBe(primaryActions);
    expect(
      Array.from(
        dangerActions?.querySelectorAll<HTMLButtonElement>("button") ?? []
      ).map((button) => button.dataset.testid)
    ).toEqual(["token-clear"]);
  });

  it("tests the token via background messaging and shows feedback", async () => {
    const testButton = dom.window.document.querySelector<HTMLButtonElement>(
      '[data-testid="token-test"]'
    );
    expect(testButton).not.toBeNull();

    await act(async () => {
      testButton?.click();
      await flush(dom.window);
    });

    expect(chromeStub.runtime.sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({ action: "testAiToken" }),
      expect.any(Function)
    );
    expect(dom.window.document.body.textContent).toContain("トークン");
  });

  it("saves and clears the custom prompt using local storage", async () => {
    const prompt = dom.window.document.querySelector<HTMLTextAreaElement>(
      '[data-testid="custom-prompt"]'
    );
    const save = dom.window.document.querySelector<HTMLButtonElement>(
      '[data-testid="prompt-save"]'
    );
    const clear = dom.window.document.querySelector<HTMLButtonElement>(
      '[data-testid="prompt-clear"]'
    );

    await act(async () => {
      inputValue(dom.window, prompt as HTMLTextAreaElement, "custom prompt");
      save?.click();
      await flush(dom.window);
    });

    expect(chromeStub.storage.local.set).toHaveBeenCalledWith(
      expect.objectContaining({ aiCustomPrompt: "custom prompt" }),
      expect.any(Function)
    );

    await act(async () => {
      clear?.click();
      await flush(dom.window);
    });

    expect(chromeStub.storage.local.remove).toHaveBeenCalledWith(
      ["aiCustomPrompt", "openaiCustomPrompt"],
      expect.any(Function)
    );
  });

  it("saves the selected model using local storage", async () => {
    const modelSelect = dom.window.document.querySelector<HTMLButtonElement>(
      '[data-testid="ai-model"]'
    );
    expect(modelSelect).not.toBeNull();

    expect(modelSelect?.textContent).toContain(DEFAULT_OPENAI_MODEL);

    await act(async () => {
      await selectBaseUiOption(
        dom.window,
        modelSelect as HTMLButtonElement,
        OPENAI_MODELS.GPT_6_1_SOL
      );
      await flush(dom.window);
    });

    expect(chromeStub.storage.local.set).toHaveBeenCalledWith(
      expect.objectContaining({ aiModel: OPENAI_MODELS.GPT_6_1_SOL }),
      expect.any(Function)
    );
    expect(modelSelect?.textContent).toContain(OPENAI_MODELS.GPT_6_1_SOL);
  });

  it("switches provider and persists a consistent provider/model pair", async () => {
    const anthropicRadio = dom.window.document.querySelector<HTMLInputElement>(
      'input[name="aiProvider"][value="anthropic"]'
    );
    expect(anthropicRadio).not.toBeNull();

    await act(async () => {
      anthropicRadio?.click();
      await flush(dom.window);
    });

    expect(chromeStub.storage.local.set).toHaveBeenCalledWith(
      {
        aiModel: ANTHROPIC_MODELS.CLAUDE_SONNET_5,
        aiProvider: "anthropic",
      },
      expect.any(Function)
    );

    const modelSelect = dom.window.document.querySelector<HTMLButtonElement>(
      '[data-testid="ai-model"]'
    );
    expect(modelSelect?.textContent).toContain(
      ANTHROPIC_MODELS.CLAUDE_SONNET_5
    );

    const openaiRadio = dom.window.document.querySelector<HTMLInputElement>(
      'input[name="aiProvider"][value="openai"]'
    );
    await act(async () => {
      openaiRadio?.click();
      await flush(dom.window);
    });
    expect(chromeStub.storage.local.set).toHaveBeenLastCalledWith(
      expect.objectContaining({ aiModel: DEFAULT_OPENAI_MODEL }),
      expect.any(Function)
    );
    expect(modelSelect?.textContent).toContain(DEFAULT_OPENAI_MODEL);
  });

  it("keeps token actions disabled until the latest provider has loaded and saved", async () => {
    const anthropic = aiControl<HTMLInputElement>(
      'input[name="aiProvider"][value="anthropic"]'
    );
    const zai = aiControl<HTMLInputElement>(
      'input[name="aiProvider"][value="zai"]'
    );
    const token = aiControl<HTMLInputElement>('[data-testid="ai-token"]');
    const save = aiControl<HTMLButtonElement>('[data-testid="token-save"]');
    const test = aiControl<HTMLButtonElement>('[data-testid="token-test"]');
    const model = aiControl<HTMLButtonElement>('[data-testid="ai-model"]');
    const providerControls = anthropic.closest("[aria-busy]");
    const status = aiControl('[data-section="provider"] [role="status"]');
    const reads = new Map<string, (items: unknown) => void>();
    const writes: (() => void)[] = [];
    chromeStub.storage.local.get.mockImplementation(
      (keys: string[], callback: (items: unknown) => void) => {
        reads.set(keys.join(","), callback);
      }
    );
    chromeStub.storage.local.set.mockImplementation(
      (_items: unknown, callback: () => void) => {
        writes.push(callback);
      }
    );
    chromeStub.runtime.sendMessage.mockClear();

    await act(async () => anthropic.click());
    expect(status.textContent).toContain(
      "Anthropic (Claude)のトークンを読み込み中"
    );
    expect(providerControls?.getAttribute("aria-busy")).toBe("false");
    expect(token.value).toBe("");
    expect(model.textContent).toContain("未確定");
    expect(save.disabled).toBe(true);
    expect(test.disabled).toBe(true);
    await act(async () => {
      save.click();
      test.click();
      zai.click();
      await flush(dom.window);
    });
    await act(async () =>
      reads.get("zaiApiToken")?.({ zaiApiToken: "dummy-zai" })
    );
    expect(zai.checked).toBe(true);
    expect(status.textContent).toContain("z.aiへの切替を保存中");
    expect(token.value).toBe("");
    expect(save.disabled).toBe(true);
    expect(test.disabled).toBe(true);
    expect(chromeStub.runtime.sendMessage).not.toHaveBeenCalled();

    await act(async () => writes[0]?.());
    await act(async () =>
      reads.get("anthropicApiToken")?.({ anthropicApiToken: "dummy-stale" })
    );
    expect(writes).toHaveLength(1);
    expect(zai.checked).toBe(true);
    expect(status.textContent).toBe("");
    expect(model.textContent).toContain(ZAI_MODELS.GLM_4_7);
    expect(token.value).toBe("dummy-zai");
    expect(save.disabled).toBe(false);
    await act(async () => test.click());
    expect(chromeStub.runtime.sendMessage).toHaveBeenCalledWith(
      { action: "testAiToken", provider: "zai", token: "dummy-zai" },
      expect.any(Function)
    );
  });

  it.each(["read", "save"])(
    "restores the previous settings after a provider %s failure and allows retry",
    async (failure) => {
      const openai = aiControl<HTMLInputElement>(
        'input[name="aiProvider"][value="openai"]'
      );
      const anthropic = aiControl<HTMLInputElement>(
        'input[name="aiProvider"][value="anthropic"]'
      );
      const token = aiControl<HTMLInputElement>('[data-testid="ai-token"]');
      const model = aiControl<HTMLButtonElement>('[data-testid="ai-model"]');
      const test = aiControl<HTMLButtonElement>('[data-testid="token-test"]');
      const status = aiControl('[data-section="provider"] [role="status"]');
      const previousModel = model.textContent;
      chromeStub.storage.local.get.mockImplementation(
        (_keys: string[], callback: (items: unknown) => void) => {
          callback({ anthropicApiToken: "dummy-anthropic" });
        }
      );
      if (failure === "read") {
        chromeStub.storage.local.get.mockImplementationOnce(
          (_keys: string[], callback: (items: unknown) => void) => {
            chromeStub.runtime.lastError = { message: "dummy read failure" };
            callback({});
            chromeStub.runtime.lastError = null;
          }
        );
      } else {
        chromeStub.storage.local.set.mockImplementationOnce(
          (_items: unknown, callback: () => void) => {
            chromeStub.runtime.lastError = { message: "dummy save failure" };
            callback();
            chromeStub.runtime.lastError = null;
          }
        );
      }
      chromeStub.runtime.sendMessage.mockClear();

      await act(async () => anthropic.click());
      expect(openai.checked).toBe(true);
      expect(model.textContent).toBe(previousModel);
      expect(token.value).toBe("sk-existing");
      expect(status.textContent).toContain(
        failure === "read"
          ? "Anthropic (Claude)のトークンを読み込めなかったため、OpenAIに戻しました。"
          : "Anthropic (Claude)への切替を保存できなかったため、OpenAIに戻しました。"
      );
      expect(status.textContent).toContain("もう一度選択してください。");
      expect(dom.window.document.body.textContent).not.toContain(
        `dummy ${failure} failure`
      );
      if (failure === "read") {
        expect(chromeStub.storage.local.set).not.toHaveBeenCalled();
      }
      expect(chromeStub.runtime.sendMessage).not.toHaveBeenCalled();
      await act(async () => test.click());
      expect(chromeStub.runtime.sendMessage).toHaveBeenLastCalledWith(
        { action: "testAiToken", provider: "openai", token: "sk-existing" },
        expect.any(Function)
      );
      expect(status.textContent).toContain("OpenAIに戻しました。");

      await act(async () => anthropic.click());
      expect(anthropic.checked).toBe(true);
      expect(token.value).toBe("dummy-anthropic");
      expect(status.textContent).toBe("");
    }
  );

  it("restores the selected model when its write fails", async () => {
    const model = aiControl<HTMLButtonElement>('[data-testid="ai-model"]');
    const test = aiControl<HTMLButtonElement>('[data-testid="token-test"]');
    const previousModel = model.textContent;
    const writes: (() => void)[] = [];
    const status = aiControl('[data-section="model"] [role="status"]');
    chromeStub.storage.local.set.mockImplementationOnce(
      (_items: unknown, callback: () => void) => {
        writes.push(callback);
      }
    );

    await act(async () => {
      await selectBaseUiOption(dom.window, model, OPENAI_MODELS.GPT_6_1_SOL);
      await flush(dom.window);
    });
    expect(status.textContent).toContain("モデルを保存中");
    expect(model.disabled).toBe(false);
    expect(model.getAttribute("aria-disabled")).toBe("true");
    expect(test.disabled).toBe(true);
    await act(async () => model.click());
    expect(model.getAttribute("aria-expanded")).toBe("false");

    await act(async () => {
      chromeStub.runtime.lastError = { message: "dummy write failure" };
      writes[0]?.();
      chromeStub.runtime.lastError = null;
      await flush(dom.window);
    });

    expect(model.textContent).toBe(previousModel);
    expect(model.disabled).toBe(false);
    expect(test.disabled).toBe(false);
    expect(status.textContent).toContain(
      "元の選択に戻しました。もう一度選択してください。"
    );
  });

  it("offers reload after a provider mismatch and preserves an unsaved prompt edit", async () => {
    const prompt = aiControl<HTMLTextAreaElement>(
      '[data-testid="custom-prompt"]'
    );
    const test = aiControl<HTMLButtonElement>('[data-testid="token-test"]');
    const model = aiControl<HTMLButtonElement>('[data-testid="ai-model"]');
    const token = aiControl<HTMLInputElement>('[data-testid="ai-token"]');
    const showToken = aiControl<HTMLButtonElement>(
      '[data-testid="token-visible"]'
    );
    const anthropic = aiControl<HTMLInputElement>(
      'input[name="aiProvider"][value="anthropic"]'
    );
    const status = aiControl('[data-section="provider"] [role="status"]');
    const selectedRadio = aiControl(
      '[data-section="provider"] [role="radio"][aria-checked="true"]'
    );
    chromeStub.runtime.sendMessage.mockImplementationOnce(
      (_request: unknown, respond: (data: unknown) => void) =>
        respond(Result.fail(AI_TOKEN_PROVIDER_CHANGED))
    );
    act(() => {
      inputValue(dom.window, prompt, "編集中の追加指示");
      inputValue(dom.window, token, "dummy-unsaved-token");
    });
    await act(async () => {
      showToken.click();
      selectedRadio.focus();
      test.click();
      await flush(dom.window);
    });
    expect(status.textContent).toContain(
      "別の画面で保存済みのプロバイダーが変更されました"
    );
    expect(status.textContent).toContain("入力中のトークンは破棄されます");
    expect(token.type).toBe("text");
    expect(token.value).toBe("dummy-unsaved-token");
    expect(model.getAttribute("aria-disabled")).toBe("true");
    expect(anthropic.closest('[aria-disabled="true"]')).not.toBeNull();
    expect(dom.window.document.activeElement).toBe(selectedRadio);
    await act(async () => anthropic.click());
    expect(chromeStub.storage.local.set).not.toHaveBeenCalled();

    chromeStub.runtime.sendMessage.mockImplementationOnce(
      (_request: unknown, respond: (data: unknown) => void) =>
        respond(Result.fail(AI_TOKEN_PROVIDER_CHANGED))
    );
    await act(async () => test.click());
    expect(
      aiControl('[data-section="token"] [role="status"]').textContent
    ).toContain("設定の再読み込みが必要です。");

    chromeStub.runtime.sendMessage.mockImplementationOnce(
      (_request: unknown, respond: (data: unknown) => void) =>
        respond(Result.succeed({}))
    );
    await act(async () => test.click());
    expect(status.textContent).not.toContain(
      "別の画面で保存済みのプロバイダーが変更されました"
    );
    expect(status.textContent).toContain(
      "モデルを変更するには、保存済みの設定を再読み込みしてください。"
    );
    expect(model.getAttribute("aria-disabled")).toBe("true");
    const reload = aiControl<HTMLButtonElement>(
      '[data-section="provider"] button'
    );
    chromeStub.storage.local.get.mockImplementationOnce(
      (_keys: string[], respond: (data: unknown) => void) =>
        respond({
          aiCustomPrompt: "保存された追加指示",
          aiProvider: "anthropic",
          anthropicApiToken: "dummy-current",
        })
    );
    await act(async () => {
      reload.focus();
      reload.click();
      await flush(dom.window);
    });
    expect(token.value).toBe("dummy-current");
    expect(token.type).toBe("password");
    expect(model.disabled).toBe(false);
    expect(model.getAttribute("aria-disabled")).toBeNull();
    expect(dom.window.document.activeElement).toBe(token);
    expect(prompt.value).toBe("編集中の追加指示");
    expect(status.textContent).toBe("");
  });

  it.each([
    { action: "edit", reply: Result.succeed({}), selector: null },
    {
      action: "reload",
      reply: Result.fail(AI_TOKEN_PROVIDER_CHANGED),
      selector: '[data-section="provider"] button',
    },
    {
      action: "switch",
      reply: Result.succeed({}),
      selector: 'input[name="aiProvider"][value="anthropic"]',
    },
    {
      action: "token-clear",
      reply: Result.succeed({}),
      selector: '[data-testid="token-clear"]',
    },
    {
      action: "token-save",
      reply: Result.fail("dummy connection failure"),
      selector: '[data-testid="token-save"]',
    },
  ])(
    "discards a pending test after $action",
    async ({ action, reply, selector }) => {
      const test = aiControl<HTMLButtonElement>('[data-testid="token-test"]');
      const status = aiControl('[data-section="provider"] [role="status"]');
      const connection = aiControl('[data-section="token"] [role="status"]');
      const replies: ((data: unknown) => void)[] = [];
      if (action === "reload") {
        chromeStub.runtime.sendMessage.mockImplementationOnce(
          (_request: unknown, respond: (data: unknown) => void) =>
            respond(Result.fail(AI_TOKEN_PROVIDER_CHANGED))
        );
        await act(async () => test.click());
      }
      chromeStub.runtime.sendMessage.mockImplementationOnce(
        (_request: unknown, respond: (data: unknown) => void) =>
          replies.push(respond)
      );

      chromeStub.runtime.sendMessage.mockClear();
      act(() => {
        test.focus();
        test.click();
      });
      if (action === "edit") {
        expect(connection.textContent).toContain("OpenAIの接続を確認中");
        expect(test.getAttribute("aria-disabled")).toBe("true");
        expect(dom.window.document.activeElement).toBe(test);
        await act(async () => test.click());
        expect(chromeStub.runtime.sendMessage).toHaveBeenCalledTimes(1);
      }
      await act(async () => {
        if (selector === null) {
          const token = aiControl<HTMLInputElement>('[data-testid="ai-token"]');
          inputValue(dom.window, token, "dummy-edited-token");
        } else {
          aiControl(selector).click();
        }
        await flush(dom.window);
      });
      const statusBeforeReply = status.textContent;
      if (action === "switch") {
        expect(dom.window.document.body.textContent).toContain(
          "進行中の接続テストの結果表示を取り消しました。"
        );
      }
      expect(connection.textContent).toBe("");
      await act(async () => replies[0]?.(reply));
      expect(status.textContent).toBe(statusBeforeReply);
      expect(connection.textContent).toBe("");
    }
  );

  it.each(["token", "model"])(
    "clears a completed connection result when the %s changes",
    async (target) => {
      const test = aiControl<HTMLButtonElement>('[data-testid="token-test"]');
      const token = aiControl<HTMLInputElement>('[data-testid="ai-token"]');
      const status = aiControl('[data-section="token"] [role="status"]');
      chromeStub.runtime.sendMessage.mockImplementationOnce(
        (_request: unknown, reply: (response: unknown) => void) =>
          reply(Result.succeed({}))
      );
      await act(async () => test.click());
      expect(status.textContent).toContain("OpenAIの接続を確認しました");
      if (target === "token") {
        await act(async () => inputValue(dom.window, token, "dummy-new-token"));
      } else {
        const model = aiControl<HTMLButtonElement>('[data-testid="ai-model"]');
        await act(async () =>
          selectBaseUiOption(dom.window, model, OPENAI_MODELS.GPT_6_1_SOL)
        );
        expect(chromeStub.storage.local.set).toHaveBeenCalledWith(
          { aiModel: OPENAI_MODELS.GPT_6_1_SOL },
          expect.any(Function)
        );
      }
      expect(status.textContent).toBe("");
      expect(dom.window.document.body.textContent).not.toContain(
        "OpenAIの接続を確認しました"
      );
    }
  );

  it.each(["token-save", "token-clear", "prompt-save", "prompt-clear"])(
    "protects storage during a mismatch when activating %s",
    async (action) => {
      const test = aiControl<HTMLButtonElement>('[data-testid="token-test"]');
      chromeStub.runtime.sendMessage.mockImplementationOnce(
        (_request: unknown, respond: (data: unknown) => void) =>
          respond(Result.fail(AI_TOKEN_PROVIDER_CHANGED))
      );
      await act(async () => test.click());
      const reload = aiControl<HTMLButtonElement>(
        '[data-section="provider"] button'
      );
      const writes: (() => void)[] = [];
      const holdWrite = (_items: unknown, complete: () => void) => {
        writes.push(complete);
      };
      chromeStub.storage.local.set.mockImplementationOnce(holdWrite);
      chromeStub.storage.local.remove.mockImplementationOnce(holdWrite);
      chromeStub.storage.local.get.mockClear();

      const button = aiControl<HTMLButtonElement>(`[data-testid="${action}"]`);
      act(() => {
        button.focus();
        button.click();
      });
      if (action.startsWith("token-")) {
        expect(button.disabled).toBe(true);
        expect(chromeStub.storage.local.set).not.toHaveBeenCalled();
        expect(chromeStub.storage.local.remove).not.toHaveBeenCalled();
        expect(reload.getAttribute("aria-disabled")).toBeNull();
        return;
      }
      expect(button.disabled).toBe(false);
      expect(button.getAttribute("aria-disabled")).toBe("true");
      expect(dom.window.document.activeElement).toBe(button);
      act(() => button.click());
      expect(writes).toHaveLength(1);
      expect(reload.getAttribute("aria-disabled")).toBe("true");
      await act(async () => reload.click());
      expect(chromeStub.storage.local.get).not.toHaveBeenCalled();

      await act(async () => writes[0]?.());
      expect(reload.getAttribute("aria-disabled")).toBeNull();
    }
  );

  it.each(["token-save", "token-clear"])(
    "keeps focus on %s while storage is pending",
    async (action) => {
      const writes: (() => void)[] = [];
      const write =
        action === "token-save"
          ? chromeStub.storage.local.set
          : chromeStub.storage.local.remove;
      write.mockImplementationOnce((_items: unknown, complete: () => void) =>
        writes.push(complete)
      );
      const button = aiControl<HTMLButtonElement>(`[data-testid="${action}"]`);
      act(() => {
        button.focus();
        button.click();
      });
      expect(button.disabled).toBe(false);
      expect(button.getAttribute("aria-disabled")).toBe("true");
      expect(dom.window.document.activeElement).toBe(button);
      act(() => button.click());
      expect(write).toHaveBeenCalledTimes(1);
      await act(async () => writes[0]?.());
      expect(button.getAttribute("aria-disabled")).toBeNull();
    }
  );

  it.each(["pending", "completed"])(
    "syncs an external model change and clears the %s connection test",
    async (connection) => {
      const token = aiControl<HTMLInputElement>('[data-testid="ai-token"]');
      const prompt = aiControl<HTMLTextAreaElement>(
        '[data-testid="custom-prompt"]'
      );
      const test = aiControl<HTMLButtonElement>('[data-testid="token-test"]');
      const model = aiControl('[data-testid="ai-model"]');
      const status = aiControl('[data-section="token"] [role="status"]');
      const replies: ((response: unknown) => void)[] = [];
      act(() => {
        inputValue(dom.window, token, "dummy-unsaved-token");
        inputValue(dom.window, prompt, "編集中の追加指示");
      });
      chromeStub.runtime.sendMessage.mockImplementationOnce(
        (_request: unknown, reply: (response: unknown) => void) =>
          replies.push(reply)
      );
      await act(async () => test.click());
      if (connection === "completed") {
        await act(async () => replies[0]?.(Result.succeed({})));
        expect(status.textContent).toContain("OpenAIの接続を確認しました");
      }

      act(() => {
        for (const listener of storageListeners) {
          listener(
            { aiModel: { newValue: OPENAI_MODELS.GPT_6_1_SOL } },
            "local"
          );
        }
      });
      expect(model.textContent).toContain(OPENAI_MODELS.GPT_6_1_SOL);
      expect(status.textContent).toBe("");
      expect(token.value).toBe("dummy-unsaved-token");
      expect(prompt.value).toBe("編集中の追加指示");
      expect(chromeStub.storage.local.set).not.toHaveBeenCalled();
      if (connection === "pending") {
        await act(async () => replies[0]?.(Result.succeed({})));
        expect(status.textContent).toBe("");
      }
    }
  );

  it("keeps a newer saved model when an older settings read finishes", async () => {
    const test = aiControl<HTMLButtonElement>('[data-testid="token-test"]');
    chromeStub.runtime.sendMessage.mockImplementationOnce(
      (_request: unknown, respond: (data: unknown) => void) =>
        respond(Result.fail(AI_TOKEN_PROVIDER_CHANGED))
    );
    await act(async () => test.click());
    const reads: ((data: unknown) => void)[] = [];
    chromeStub.storage.local.get.mockImplementationOnce(
      (_keys: string[], respond: (data: unknown) => void) => reads.push(respond)
    );
    const reload = aiControl('[data-section="provider"] button');
    act(() => reload.click());
    act(() => {
      for (const listener of storageListeners) {
        listener({ aiModel: { newValue: OPENAI_MODELS.GPT_6_1_SOL } }, "local");
      }
    });
    await act(async () =>
      reads[0]?.({ aiModel: DEFAULT_OPENAI_MODEL, aiProvider: "openai" })
    );
    expect(aiControl('[data-testid="ai-model"]').textContent).toContain(
      OPENAI_MODELS.GPT_6_1_SOL
    );
  });

  it("shows the saved model if it changes before a provider save completes", async () => {
    const writes: (() => void)[] = [];
    chromeStub.storage.local.set.mockImplementationOnce(
      (_items: unknown, complete: () => void) => writes.push(complete)
    );
    const anthropic = aiControl('input[name="aiProvider"][value="anthropic"]');
    await act(async () => anthropic.click());
    expect(writes).toHaveLength(1);
    const aiModel = ANTHROPIC_MODELS.CLAUDE_OPUS_5;
    act(() => {
      for (const listener of storageListeners) {
        listener({ aiModel: { newValue: aiModel } }, "local");
      }
    });
    chromeStub.storage.local.get.mockImplementationOnce(
      (_keys: string[], respond: (data: unknown) => void) =>
        respond({ aiModel, aiProvider: "anthropic" })
    );
    await act(async () => writes[0]?.());
    expect(aiControl('[data-testid="ai-model"]').textContent).toContain(
      aiModel
    );
  });

  it("orders theme options into primary and auto groups", () => {
    const primaryOptions = dom.window.document.querySelector<HTMLElement>(
      '[data-testid="theme-primary-options"]'
    );
    const autoOption = dom.window.document.querySelector<HTMLElement>(
      '[data-testid="theme-auto-option"]'
    );

    expect(primaryOptions).not.toBeNull();
    expect(primaryOptions?.textContent).toContain("ダーク");
    expect(primaryOptions?.textContent).toContain("ライト");
    expect(autoOption).not.toBeNull();
    expect(autoOption?.textContent).toContain("自動");
  });
});
