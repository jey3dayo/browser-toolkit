import { Result } from "@praha/byethrow";
import type { JSDOM } from "jsdom";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flush } from "../helpers/async";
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

describe("popup context actions (React UI)", () => {
  let dom: JSDOM;
  let chromeStub: PopupChromeStub;

  beforeEach(async () => {
    vi.resetModules();

    dom = createPopupDom();
    chromeStub = createPopupChromeStub();

    chromeStub.storage.sync.get.mockImplementation(
      (keys: string[], callback: (items: unknown) => void) => {
        chromeStub.runtime.lastError = null;
        const keyList = Array.isArray(keys) ? keys : [String(keys)];
        if (keyList.includes("contextActions")) {
          callback({
            contextActions: [
              {
                id: "builtin:summarize",
                kind: "text",
                prompt: "{{text}}",
                title: "要約",
              },
            ],
          });
          return;
        }
        callback({});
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
        callback([{ id: 1, title: "Example", url: "https://example.com/" }]);
      }
    );

    chromeStub.runtime.sendMessage.mockImplementation(
      (message: unknown, callback: (resp: unknown) => void) => {
        chromeStub.runtime.lastError = null;
        const { action } = message as { action?: unknown };
        if (action === "runContextAction") {
          callback(
            Result.succeed({
              resultType: "text",
              source: "selection",
              text: "summary",
            })
          );
          return;
        }
        callback(Result.succeed({}));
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
        writeText: vi.fn(async () => undefined),
      },
    });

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

  async function runSummary(): Promise<void> {
    const button = dom.window.document.querySelector<HTMLButtonElement>(
      'button[data-action-id="builtin:summarize"]'
    );
    expect(button).not.toBeNull();
    await act(async () => {
      button?.click();
      await flush(dom.window);
    });
  }

  function replyWithTarget(url: string, source: "page" | "selection"): void {
    chromeStub.tabs.sendMessage.mockImplementationOnce((...args: unknown[]) => {
      const callback = args.find((item) => typeof item === "function");
      callback?.({ source, text: "target text", url });
    });
  }

  it("stops the AI request when the tab replies with a different page URL", async () => {
    replyWithTarget("https://example.com/other-article", "selection");
    chromeStub.runtime.sendMessage.mockClear();

    await runSummary();

    expect(chromeStub.runtime.sendMessage).not.toHaveBeenCalled();
    expect(dom.window.document.body.textContent).toContain(
      "対象ページを表示して、ポップアップを開き直してください。"
    );
  });

  it.each([
    { activeTabChanged: false, decision: "本文を送信" },
    { activeTabChanged: false, decision: "キャンセル" },
    { activeTabChanged: true, decision: "本文を送信" },
  ])(
    "gates page body sends ($decision, active tab changed: $activeTabChanged)",
    async ({ activeTabChanged, decision }) => {
      replyWithTarget("https://example.com/", "page");
      chromeStub.runtime.sendMessage.mockClear();

      await runSummary();

      expect(chromeStub.runtime.sendMessage).not.toHaveBeenCalled();
      const dialog = dom.window.document.querySelector('[role="dialog"]');
      expect(dialog?.textContent).toContain("https://example.com/");
      const button = Array.from(dialog?.querySelectorAll("button") ?? []).find(
        (item) => item.textContent === decision
      );
      expect(button).toBeDefined();
      if (activeTabChanged) {
        chromeStub.tabs.query.mockImplementation(
          (_query: unknown, callback?: (tabs: unknown[]) => void) => {
            callback?.([{ id: 2, url: "https://example.com/" }]);
          }
        );
      }
      await act(async () => {
        button?.click();
        await flush(dom.window);
      });

      if (decision === "本文を送信" && !activeTabChanged) {
        expect(chromeStub.runtime.sendMessage).toHaveBeenCalledWith(
          expect.objectContaining({
            action: "runContextAction",
            target: {
              source: "page",
              text: "target text",
              url: "https://example.com/",
            },
          }),
          expect.any(Function)
        );
      } else {
        expect(chromeStub.runtime.sendMessage).not.toHaveBeenCalled();
      }
    }
  );

  it("runs builtin:summarize and renders the result + source", async () => {
    const button = dom.window.document.querySelector<HTMLButtonElement>(
      'button[data-action-id="builtin:summarize"]'
    );
    expect(button?.textContent).toContain("要約");

    await act(async () => {
      button?.click();
      await flush(dom.window);
    });

    const output = dom.window.document.querySelector<HTMLTextAreaElement>(
      '[data-testid="action-output"]'
    );
    expect(output?.value).toBe("summary");

    const source = dom.window.document.querySelector(
      '[data-testid="action-source"]'
    );
    expect(source?.textContent).toBe("選択範囲");

    expect(chromeStub.runtime.sendMessage).toHaveBeenCalled();
  });

  it("renders template variable hints", () => {
    const hints = dom.window.document.querySelector(
      '[data-testid="template-vars"]'
    );
    expect(hints?.textContent).toContain("{{text}}");
    expect(hints?.textContent).toContain("{{title}}");
    expect(hints?.textContent).toContain("{{url}}");
    expect(hints?.textContent).toContain("{{source}}");
  });

  it("copies output text to clipboard and shows a success toast", async () => {
    const button = dom.window.document.querySelector<HTMLButtonElement>(
      'button[data-action-id="builtin:summarize"]'
    );
    await act(async () => {
      button?.click();
      await flush(dom.window);
    });

    const copyButton = dom.window.document.querySelector<HTMLButtonElement>(
      '[data-testid="copy-output"]'
    );
    expect(copyButton).not.toBeNull();

    await act(async () => {
      copyButton?.click();
      await flush(dom.window);
    });

    const clipboard = dom.window.navigator.clipboard as unknown as {
      writeText: ReturnType<typeof vi.fn>;
    };
    expect(clipboard.writeText).toHaveBeenCalledWith("summary");
    expect(dom.window.document.body.textContent).toContain("コピーしました");
  });

  it("shows an error toast when clipboard write fails and keeps output intact", async () => {
    const clipboard = dom.window.navigator.clipboard as unknown as {
      writeText: ReturnType<typeof vi.fn>;
    };
    clipboard.writeText.mockRejectedValueOnce(new Error("denied"));

    const button = dom.window.document.querySelector<HTMLButtonElement>(
      'button[data-action-id="builtin:summarize"]'
    );
    await act(async () => {
      button?.click();
      await flush(dom.window);
    });

    const output = dom.window.document.querySelector<HTMLTextAreaElement>(
      '[data-testid="action-output"]'
    );
    expect(output?.value).toBe("summary");

    const copyButton = dom.window.document.querySelector<HTMLButtonElement>(
      '[data-testid="copy-output"]'
    );
    await act(async () => {
      copyButton?.click();
      await flush(dom.window);
    });

    expect(dom.window.document.body.textContent).toContain(
      "コピーに失敗しました"
    );
    expect(output?.value).toBe("summary");
  });

  it("does not crash when background returns an invalid response", async () => {
    chromeStub.runtime.sendMessage.mockImplementationOnce(
      (_message: unknown, callback: (resp: unknown) => void) => {
        chromeStub.runtime.lastError = null;
        callback(undefined);
      }
    );

    const button = dom.window.document.querySelector<HTMLButtonElement>(
      'button[data-action-id="builtin:summarize"]'
    );
    await act(async () => {
      button?.click();
      await flush(dom.window);
    });

    const output = dom.window.document.querySelector<HTMLTextAreaElement>(
      '[data-testid="action-output"]'
    );
    expect(output).toBeNull();
    expect(
      dom.window.document.querySelector('[data-testid="action-output-empty"]')
    ).not.toBeNull();
  });
});
