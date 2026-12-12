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
        callback([
          {
            id: 1,
            status: "loading",
            title: "Example",
            url: "https://example.com/",
          },
        ]);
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

  function replyWithTarget(
    url: string,
    source: "page" | "selection",
    text = "target text"
  ): void {
    chromeStub.tabs.sendMessage.mockImplementationOnce((...args: unknown[]) => {
      const callback = args.find((item) => typeof item === "function");
      callback?.({ source, text, url });
    });
  }

  it("stops the AI request when the tab replies with a different page URL", async () => {
    replyWithTarget("https://example.com/other-article", "selection");
    chromeStub.runtime.sendMessage.mockClear();

    await runSummary();

    expect(chromeStub.runtime.sendMessage).not.toHaveBeenCalled();
    expect(dom.window.document.body.textContent).toContain(
      "元の Web ページを表示して、ポップアップを開き直してください。"
    );
  });

  it.each([
    { decision: "本文を送信", nextTab: null },
    { decision: "キャンセル", nextTab: null },
    { decision: "本文を送信", nextTab: { id: 2, url: "https://example.com/" } },
    {
      decision: "本文を送信",
      nextTab: { id: 1, url: "https://example.com/other-article" },
    },
  ])(
    "gates page body sends ($decision, next tab: $nextTab)",
    async ({ nextTab, decision }) => {
      replyWithTarget("https://example.com/", "page");
      chromeStub.runtime.sendMessage.mockClear();

      await runSummary();

      expect(chromeStub.runtime.sendMessage).not.toHaveBeenCalled();
      const dialog = dom.window.document.querySelector('[role="dialog"]');
      expect(dialog?.querySelector("textarea")?.value).toBe(
        "https://example.com/"
      );
      const button = Array.from(dialog?.querySelectorAll("button") ?? []).find(
        (item) => item.textContent === decision
      );
      expect(button).toBeDefined();
      if (nextTab) {
        chromeStub.tabs.query.mockImplementation(
          (_query: unknown, callback?: (tabs: unknown[]) => void) => {
            callback?.([nextTab]);
          }
        );
      }
      await act(async () => {
        button?.click();
        await flush(dom.window);
      });

      if (decision === "本文を送信" && !nextTab) {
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

  it("preserves the previous selection and result when page confirmation is cancelled", async () => {
    await runSummary();
    replyWithTarget("https://example.com/", "page");
    chromeStub.runtime.sendMessage.mockClear();

    await runSummary();

    const output = dom.window.document.querySelector<HTMLTextAreaElement>(
      '[data-testid="action-output"]'
    );
    const source = dom.window.document.querySelector(
      '[data-testid="action-source"]'
    );
    const trigger = dom.window.document.querySelector(
      'button[data-action-id="builtin:summarize"]'
    );
    const status = dom.window.document.querySelector(".summary-run-status");
    const cancel = Array.from(
      dom.window.document.querySelectorAll<HTMLButtonElement>(
        '[role="dialog"] button'
      )
    ).find((button) => button.textContent === "キャンセル");
    expect(output?.value).toBe("summary");
    expect(source?.textContent).toBe("選択範囲");
    expect(trigger?.getAttribute("aria-disabled")).toBe("true");
    expect(status?.textContent).toBe("対象を確認中…");
    expect(cancel).toBeDefined();

    await act(async () => {
      cancel?.click();
      await flush(dom.window);
    });

    expect(chromeStub.runtime.sendMessage).not.toHaveBeenCalled();
    expect(output?.value).toBe("summary");
    expect(source?.textContent).toBe("選択範囲");
    expect(trigger?.getAttribute("aria-disabled")).toBe("false");
    expect(status?.textContent).toBe("");
  });

  it("checks the current URL before displaying the page confirmation", async () => {
    chromeStub.tabs.sendMessage.mockImplementationOnce((...args: unknown[]) => {
      const callback = args.find((item) => typeof item === "function");
      chromeStub.tabs.query.mockImplementation(
        (_query: unknown, respond?: (tabs: unknown[]) => void) => {
          respond?.([{ id: 1, url: "https://example.com/other-article" }]);
        }
      );
      callback?.({
        source: "page",
        text: "target text",
        url: "https://example.com/",
      });
    });

    await runSummary();

    expect(dom.window.document.querySelector('[role="dialog"]')).toBeNull();
    expect(
      dom.window.document.querySelector(".summary-run-status")?.textContent
    ).toContain("ポップアップを開き直してください");
  });

  it("leaves selection guidance next to the action when the page body is empty", async () => {
    replyWithTarget("https://example.com/", "page", " ");

    await runSummary();

    expect(
      dom.window.document.querySelector(".summary-run-status")?.textContent
    ).toContain("テキストを選択して再試行してください");
    expect(dom.window.document.querySelector('[role="dialog"]')).toBeNull();
  });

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
