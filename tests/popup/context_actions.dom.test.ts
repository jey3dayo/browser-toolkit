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
        if (action === "summarizeEvent") {
          callback(
            Result.succeed({
              calendarUrl:
                "https://calendar.google.com/calendar/render?action=TEMPLATE",
              event: { start: "2026-12-12T10:00:00+09:00", title: "Event" },
              eventText: "event summary",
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

  async function runSummary(
    selector = 'button[data-action-id="builtin:summarize"]'
  ): Promise<void> {
    const button =
      dom.window.document.querySelector<HTMLButtonElement>(selector);
    expect(button).not.toBeNull();
    await act(async () => {
      button?.click();
      await flush(dom.window);
    });
  }

  function currentTab(tab: { id: number; url: string; pendingUrl?: string }) {
    chromeStub.tabs.query.mockImplementation(
      (_query: unknown, callback: (tabs: unknown[]) => void) => {
        chromeStub.runtime.lastError = null;
        callback([tab]);
      }
    );
  }

  async function decideOnPage(label = "本文を送信"): Promise<void> {
    const button = Array.from(
      dom.window.document.querySelectorAll<HTMLButtonElement>(
        ".confirm-dialog button"
      )
    ).find((item) => item.textContent === label);
    expect(button).toBeDefined();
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
      callback?.(
        Result.succeed({
          documentId: "stub-document",
          target: { source, text, url },
        })
      );
    });
  }

  describe.each([
    {
      pane: "pane-actions",
      selector: 'button[data-action-id="builtin:summarize"]',
    },
    {
      pane: "pane-calendar",
      selector: '[data-testid="calendar-run"]',
    },
  ])("$pane error feedback", ({ pane, selector }) => {
    it.each([
      {
        error: "Missing credential",
        errorKind: "token-missing",
        showsButton: true,
      },
      { error: "Invalid API Key", showsButton: false },
      { error: "AI sign-in required", showsButton: false },
    ])("shows settings action: $showsButton for $error", async (scenario) => {
      await act(async () => {
        dom.window.location.hash = pane;
        await flush(dom.window);
      });
      chromeStub.runtime.sendMessage.mockImplementationOnce(
        (_message: unknown, callback: (response: unknown) => void) => {
          const failure = Result.fail(scenario.error);
          callback(
            "errorKind" in scenario
              ? { ...failure, errorKind: scenario.errorKind }
              : failure
          );
        }
      );

      await runSummary(selector);

      const doc = dom.window.document;
      const settingsButton = doc.querySelector<HTMLButtonElement>(
        "button.mbu-toast-action-link"
      );
      expect(doc.body.textContent).toContain(scenario.error);
      expect(Boolean(settingsButton)).toBe(scenario.showsButton);
    });
  });

  it("stops the AI request when the tab replies with a different page URL", async () => {
    replyWithTarget("https://example.com/other-article", "selection");
    chromeStub.runtime.sendMessage.mockClear();

    await runSummary();

    expect(chromeStub.runtime.sendMessage).not.toHaveBeenCalled();
    expect(dom.window.document.body.textContent).toContain(
      "対象ページが変わりました。新しい対象で実行し直してください。"
    );
  });

  it("shows the page URL and sends the body after approval", async () => {
    const url = "https://example.com/";
    replyWithTarget(url, "page");

    await runSummary();

    expect(chromeStub.runtime.sendMessage).not.toHaveBeenCalled();
    expect(
      dom.window.document.querySelector<HTMLTextAreaElement>(
        ".confirm-dialog textarea"
      )?.value
    ).toBe(url);
    await decideOnPage();
    expect(chromeStub.runtime.sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "runContextAction",
        target: { source: "page", text: "target text", url },
      }),
      expect.any(Function)
    );
  });

  it("stops sending approved page text while its tab is navigating", async () => {
    const url = "https://example.com/";
    replyWithTarget(url, "page");
    await runSummary();
    currentTab({ id: 1, pendingUrl: "https://example.com/next", url });

    await decideOnPage();

    expect(chromeStub.runtime.sendMessage).not.toHaveBeenCalled();
    expect(
      dom.window.document.querySelector(".summary-run-status")?.textContent
    ).toBe("ページの読み込みが終わってから、もう一度実行してください。");
  });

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
    expect(output?.value).toBe("summary");
    expect(source?.textContent).toBe("選択範囲");
    expect(trigger?.getAttribute("aria-disabled")).toBe("true");
    expect(status?.textContent).toBe("");
    await decideOnPage("キャンセル");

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
      callback?.(
        Result.succeed({
          documentId: "stub-document",
          target: {
            source: "page",
            text: "target text",
            url: "https://example.com/",
          },
        })
      );
    });

    await runSummary();

    expect(dom.window.document.querySelector('[role="dialog"]')).toBeNull();
    expect(
      dom.window.document.querySelector(".summary-run-status")?.textContent
    ).toContain("新しい対象で実行し直してください");
  });

  it.each([
    {
      hash: "pane-actions",
      identity: {
        documentId: "replacement-document",
        url: "https://example.com/",
      },
      selector: '[data-action-id="builtin:summarize"]',
    },
    {
      hash: "pane-calendar",
      identity: {
        documentId: "replacement-document",
        url: "https://example.com/",
      },
      selector: '[data-testid="calendar-run"]',
    },
    {
      hash: "pane-actions",
      identity: {
        documentId: "stub-document",
        url: "https://example.com/next",
      },
      selector: '[data-action-id="builtin:summarize"]',
    },
  ])(
    "rejects a document identity change before the last probe in $hash ($identity)",
    async ({ hash, selector, identity }) => {
      await act(async () => {
        dom.window.location.hash = hash;
        await flush(dom.window);
      });
      replyWithTarget("https://example.com/", "page");
      chromeStub.runtime.sendMessage.mockClear();
      await runSummary(selector);

      const url = "https://example.com/";
      let currentIdentity = { documentId: "stub-document", url };
      chromeStub.tabs.query.mockImplementationOnce(
        (_query: unknown, callback: (tabs: unknown[]) => void) => {
          currentIdentity = identity;
          callback([{ id: 1, status: "complete", url }]);
        }
      );
      chromeStub.tabs.sendMessage.mockImplementationOnce(
        (...args: unknown[]) => {
          const callback = args.find((item) => typeof item === "function");
          callback?.(Result.succeed(currentIdentity));
        }
      );

      await decideOnPage();

      expect(chromeStub.runtime.sendMessage).not.toHaveBeenCalled();
      expect(
        dom.window.document.querySelector(".summary-run-status")?.textContent
      ).toContain("新しい対象で実行し直してください");
    }
  );

  it.each(["before confirmation", "after confirmation"])(
    "stops if the active tab changes during the document probe %s",
    async (phase) => {
      const url = "https://example.com/";
      replyWithTarget(url, "page");
      chromeStub.runtime.sendMessage.mockClear();
      if (phase === "after confirmation") {
        await runSummary();
      }
      chromeStub.tabs.sendMessage.mockImplementationOnce(
        (...args: unknown[]) => {
          const callback = args.find((item) => typeof item === "function");
          currentTab({ id: 2, url });
          callback?.(Result.succeed({ documentId: "stub-document", url }));
        }
      );

      const doc = dom.window.document;
      if (phase === "before confirmation") {
        await runSummary();
      } else {
        await decideOnPage();
      }

      expect(chromeStub.runtime.sendMessage).not.toHaveBeenCalled();
      expect(doc.querySelector(".confirm-dialog")).toBeNull();
      expect(doc.querySelector(".summary-run-status")?.textContent).toContain(
        "新しい対象で実行し直してください"
      );
    }
  );

  it.each([
    {
      error: "documentCheckTimedOut",
      probe: true,
      timeout: 3000,
    },
    {
      error: "targetReadTimedOut",
      probe: false,
      timeout: 5000,
    },
  ])(
    "stops a summary request after $timeout ms and ignores a late reply",
    async ({ error, probe, timeout }) => {
      const { createPopupRuntime } = await import("@/popup/runtime");
      const { runWithSummaryTarget } = await import(
        "@/popup/utils/summary_target"
      );
      const url = "https://example.com/";
      if (probe) {
        replyWithTarget(url, "page");
      }
      let reply: ((identity: unknown) => void) | undefined;
      chromeStub.tabs.sendMessage.mockImplementationOnce(
        (
          _tab: number,
          _message: unknown,
          callback: (identity: unknown) => void
        ) => {
          reply = callback;
        }
      );
      const confirmPage = vi.fn(async () => Result.succeed());
      const send = vi.fn(async () => {});

      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      try {
        const run = runWithSummaryTarget({
          confirmPage,
          runtime: createPopupRuntime(),
          send,
          signal: new AbortController().signal,
        });
        await vi.advanceTimersByTimeAsync(timeout);
        expect(await run).toEqual(Result.fail(error));
        expect(reply).toBeDefined();
        reply?.(
          Result.succeed(
            probe
              ? { documentId: "stub-document", url }
              : {
                  documentId: "stub-document",
                  target: { source: "selection", text: "late reply", url },
                }
          )
        );
        await Promise.resolve();

        expect(confirmPage).not.toHaveBeenCalled();
        expect(send).not.toHaveBeenCalled();
      } finally {
        vi.useRealTimers();
      }
    }
  );

  it.each([
    {
      action: "runContextAction",
      pane: "pane-actions",
      selector: 'button[data-action-id="builtin:summarize"]',
    },
    {
      action: "summarizeEvent",
      pane: "pane-calendar",
      selector: '[data-testid="calendar-run"]',
    },
  ])(
    "sends only the new run after leaving $pane during a document check",
    async ({ action, pane, selector }) => {
      const doc = dom.window.document;
      const navigateTo = async (next: string) => {
        await act(async () => {
          dom.window.location.hash = next;
          await flush(dom.window);
        });
      };
      await navigateTo(pane);
      const originalTrigger = doc.querySelector(selector);
      const url = "https://example.com/";
      replyWithTarget(url, "selection", "old target");
      let reply: ((identity: unknown) => void) | undefined;
      chromeStub.tabs.sendMessage.mockImplementationOnce(
        (
          _tab: number,
          _message: unknown,
          callback: (identity: unknown) => void
        ) => {
          reply = callback;
        }
      );

      await runSummary(selector);
      expect(reply).toBeDefined();
      expect(chromeStub.runtime.sendMessage).not.toHaveBeenCalled();
      await navigateTo("pane-create-link");
      expect(originalTrigger?.isConnected).toBe(false);
      await navigateTo(pane);
      replyWithTarget(url, "selection", "new target");
      await runSummary(selector);

      await act(async () => {
        reply?.(Result.succeed({ documentId: "stub-document", url }));
        await flush(dom.window);
      });

      expect(chromeStub.runtime.sendMessage).toHaveBeenCalledTimes(1);
      expect(chromeStub.runtime.sendMessage).toHaveBeenCalledWith(
        expect.objectContaining({
          action,
          target: expect.objectContaining({ text: "new target" }),
        }),
        expect.any(Function)
      );
    }
  );

  it("waits for the initial Web navigation from a browser page", async () => {
    chromeStub.tabs.query.mockImplementation(
      (_query: unknown, callback: (tabs: unknown[]) => void) => {
        callback([
          {
            id: 1,
            pendingUrl: "https://example.com/",
            status: "loading",
            url: "chrome://newtab/",
          },
        ]);
      }
    );

    await runSummary();

    expect(chromeStub.tabs.sendMessage).not.toHaveBeenCalled();
    expect(
      dom.window.document.querySelector(".summary-run-status")?.textContent
    ).toBe("ページの読み込みが終わってから、もう一度実行してください。");
  });

  it.each([
    {
      guidance: "ページの読み込みが終わってから、もう一度実行してください。",
      status: "loading",
    },
    { guidance: "ページを再読み込みしてください。", status: "complete" },
  ])(
    "provides $status guidance when messaging the content script fails",
    async ({ status, guidance }) => {
      chromeStub.tabs.query.mockImplementation(
        (_query: unknown, callback?: (tabs: unknown[]) => void) => {
          chromeStub.runtime.lastError = null;
          callback?.([{ id: 1, status, url: "https://example.com/" }]);
        }
      );
      chromeStub.tabs.sendMessage.mockImplementationOnce(
        (...args: unknown[]) => {
          chromeStub.runtime.lastError = { message: "No receiver" };
          const callback = args.find((item) => typeof item === "function");
          callback?.(undefined);
        }
      );

      await runSummary();

      expect(
        dom.window.document.querySelector(".summary-run-status")?.textContent
      ).toBe(guidance);
    }
  );

  it.each([
    {
      guidance: "ページを再読み込みしてください。",
      label: "untracked target",
      response: { source: "page", text: "legacy", url: "https://example.com/" },
      status: "complete",
    },
    {
      guidance: "ページを再読み込みしてください。",
      label: "old tracked target",
      response: {
        documentId: "stub-document",
        ok: true,
        target: { source: "page", text: "legacy", url: "https://example.com/" },
      },
      status: "complete",
    },
    {
      guidance: "ページを再読み込みしてください。",
      label: "invalid tracked target payload",
      response: Result.succeed({
        documentId: "stub-document",
        target: { source: "page", text: 3, url: "https://example.com/" },
      }),
      status: "complete",
    },
    {
      guidance: "ページを再読み込みしてください。",
      label: "old document probe",
      probe: true,
      response: { documentId: "stub-document", url: "https://example.com/" },
      status: "complete",
    },
    {
      guidance: "ページを再読み込みしてください。",
      label: "invalid document probe payload",
      probe: true,
      response: Result.succeed({ documentId: "", url: "https://example.com/" }),
      status: "complete",
    },
    {
      guidance:
        "対象テキストを読み取れませんでした。テキストを選択し直して実行してください。",
      label: "read failure",
      response: Result.fail("fetchFailed"),
      status: "complete",
    },
    {
      guidance: "ページの読み込みが終わってから、もう一度実行してください。",
      label: "read failure while loading",
      response: Result.fail("fetchFailed"),
      status: "loading",
    },
  ])(
    "stops before confirmation on $label",
    async ({ response, guidance, status, probe }) => {
      chromeStub.tabs.query.mockImplementation(
        (_query: unknown, callback: (tabs: unknown[]) => void) => {
          callback([{ id: 1, status, url: "https://example.com/" }]);
        }
      );
      if (probe) {
        replyWithTarget("https://example.com/", "page");
      }
      chromeStub.tabs.sendMessage.mockImplementationOnce(
        (...args: unknown[]) => {
          const callback = args.find((item) => typeof item === "function");
          callback?.(response);
        }
      );
      chromeStub.runtime.sendMessage.mockClear();

      await runSummary();

      expect(chromeStub.tabs.sendMessage).toHaveBeenCalledTimes(probe ? 2 : 1);
      expect(chromeStub.runtime.sendMessage).not.toHaveBeenCalled();
      expect(
        dom.window.document.querySelector(".summary-run-status")?.textContent
      ).toBe(guidance);
      expect(dom.window.document.querySelector('[role="dialog"]')).toBeNull();
    }
  );

  it.each([
    {
      guidance:
        "ページに送信できる本文がありません。テキストを選択して再試行してください。",
      status: "complete",
    },
    {
      guidance: "ページの読み込みが終わってから、もう一度実行してください。",
      status: "loading",
    },
  ])(
    "leaves $status guidance next to the action when the page body is empty",
    async ({ status, guidance }) => {
      chromeStub.tabs.query.mockImplementation(
        (_query: unknown, callback: (tabs: unknown[]) => void) => {
          callback([{ id: 1, status, url: "https://example.com/" }]);
        }
      );
      replyWithTarget("https://example.com/", "page", " ");

      await runSummary();

      expect(
        dom.window.document.querySelector(".summary-run-status")?.textContent
      ).toBe(guidance);
      expect(dom.window.document.querySelector('[role="dialog"]')).toBeNull();
    }
  );

  it("shows waiting text and clears the previous source once the next action starts sending", async () => {
    await runSummary();
    const doc = dom.window.document;
    replyWithTarget("https://example.com/", "page");
    let complete: ((value: unknown) => void) | undefined;
    chromeStub.runtime.sendMessage.mockImplementationOnce(
      (_message: unknown, callback: (value: unknown) => void) => {
        complete = callback;
      }
    );
    await runSummary();
    const send = Array.from(
      doc.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')
    ).find((button) => button.textContent === "本文を送信");
    expect(send).toBeDefined();
    await act(async () => {
      send?.click();
      await flush(dom.window);
    });

    expect(
      doc.querySelector('section[aria-busy="true"]')?.textContent
    ).toContain("結果を待っています。");
    expect(doc.querySelector('[data-testid="action-output"]')).toBeNull();
    expect(doc.querySelector('[data-testid="action-output-empty"]')).toBeNull();
    expect(doc.body.textContent).not.toContain("選択したテキスト");
    const progress = doc.querySelector('.summary-run-status[role="status"]');
    expect(
      progress?.querySelector(".mbu-overlay-status-shimmer")?.textContent
    ).toBe("実行中…");
    expect(
      progress
        ?.querySelector(".mbu-overlay-status-elapsed")
        ?.getAttribute("aria-hidden")
    ).toBe("true");

    await act(async () => {
      complete?.(Result.fail("送信に失敗しました"));
      await flush(dom.window);
    });

    expect(
      doc.querySelector<HTMLTextAreaElement>('[data-testid="action-output"]')
        ?.value
    ).toBe("送信に失敗しました");
    expect(doc.body.textContent).not.toContain("選択したテキスト");
    expect(progress?.textContent).toBe("");
  });

  it("keeps a calendar extraction error in the output area", async () => {
    await act(async () => {
      dom.window.location.hash = "pane-calendar";
      await flush(dom.window);
    });
    chromeStub.runtime.sendMessage.mockImplementationOnce(
      (_message: unknown, callback: (value: unknown) => void) => {
        callback(Result.fail("抽出に失敗しました"));
      }
    );

    await runSummary('[data-testid="calendar-run"]');

    const doc = dom.window.document;
    expect(
      doc.querySelector<HTMLTextAreaElement>('[data-testid="calendar-output"]')
        ?.value
    ).toBe("抽出に失敗しました");
    expect(doc.querySelector('[data-testid="calendar-source"]')).toBeNull();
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

  it.each([
    {
      oldResult: { resultType: "text", source: "selection", text: "old" },
      output: "action-output",
      pane: "pane-actions",
      selector: '[data-action-id="builtin:summarize"]',
      value: "summary",
    },
    {
      oldResult: {
        event: { start: "2026-12-12", title: "Old event" },
        eventText: "old",
      },
      output: "calendar-output",
      pane: "pane-calendar",
      selector: '[data-testid="calendar-run"]',
      value: "event summary",
    },
  ])(
    "blocks repeated runs from authentication through response and keeps the latest result in $pane",
    async ({ oldResult, output, pane, selector, value }) => {
      const navigateTo = async (next: string) => {
        await act(async () => {
          dom.window.location.hash = next;
          await flush(dom.window);
        });
      };
      await navigateTo(pane);
      let finishAuth: ((items: unknown) => void) | undefined;
      chromeStub.storage.local.get.mockImplementationOnce(
        (_keys: unknown, callback: (items: unknown) => void) => {
          finishAuth = callback;
        }
      );
      let finishRequest: ((result: unknown) => void) | undefined;
      const send = chromeStub.runtime.sendMessage;
      send.mockImplementationOnce(
        (_message: unknown, callback: (result: unknown) => void) => {
          finishRequest = callback;
        }
      );

      await runSummary(selector);
      expect(
        dom.window.document
          .querySelector(selector)
          ?.getAttribute("aria-disabled")
      ).toBe("true");
      await runSummary(selector);
      expect(send).not.toHaveBeenCalled();
      await act(async () => {
        finishAuth?.({ openaiApiToken: "sk-test" });
        await flush(dom.window);
      });

      await runSummary(selector);
      expect(send).toHaveBeenCalledTimes(1);

      await navigateTo("pane-create-link");
      await navigateTo(pane);
      await runSummary(selector);
      const outputValue = () =>
        dom.window.document.querySelector<HTMLTextAreaElement>(
          `[data-testid="${output}"]`
        )?.value;
      expect(outputValue()).toBe(value);
      await act(async () => {
        finishRequest?.(Result.succeed(oldResult));
        await flush(dom.window);
      });

      expect(outputValue()).toBe(value);
    }
  );

  it.each([
    {
      calendarUrl:
        "https://calendar.google.com/calendar/render?action=TEMPLATE",
      disabled: false,
      message: "",
      start: "2026-12-12T10:00:00+09:00",
    },
    {
      calendarUrl: undefined,
      disabled: true,
      message:
        "予定の日時を読み取れず、Google カレンダーの登録リンクを作成できませんでした。日時を含むテキストを選んで、もう一度抽出してください。",
      start: "未定",
    },
  ])(
    "reuses a calendar extraction when Google is enabled later (start: $start)",
    async ({ calendarUrl, disabled, message, start }) => {
      const doc = dom.window.document;
      chromeStub.storage.sync.get.mockImplementationOnce(
        (_keys: unknown, callback: (items: unknown) => void) => {
          callback({ calendarTargets: ["ics"] });
        }
      );
      await act(async () => {
        dom.window.location.hash = "pane-calendar";
        await flush(dom.window);
      });
      const send = chromeStub.runtime.sendMessage;
      send.mockImplementationOnce(
        (_message: unknown, callback: (result: unknown) => void) => {
          callback(
            Result.succeed({
              calendarUrl,
              event: { start, title: "Event" },
              eventText: "event summary",
            })
          );
        }
      );

      await runSummary('[data-testid="calendar-run"]');
      const googleButton = '[data-testid="calendar-open-google"]';
      expect(doc.querySelector(googleButton)).toBeNull();
      const googleCheckbox = Array.from(
        doc.querySelectorAll<HTMLLabelElement>("label")
      ).find((label) => label.textContent === "Googleカレンダー");
      expect(googleCheckbox).toBeDefined();
      await act(async () => {
        googleCheckbox?.click();
        await flush(dom.window);
      });

      expect(doc.querySelector(googleButton)).toHaveProperty(
        "disabled",
        disabled
      );
      expect(doc.querySelector(".summary-run-status")?.textContent).toBe(
        message
      );
      expect(
        doc.querySelector<HTMLTextAreaElement>(
          '[data-testid="calendar-output"]'
        )?.value
      ).toBe("event summary");
      expect(send).toHaveBeenCalledTimes(1);
    }
  );

  it.each(["get", "set"])(
    "履歴の %s に失敗しても要約を残して通知する",
    async (operation) => {
      const { local } = chromeStub.storage;
      const previous = {
        actionTitle: "要約",
        createdAt: 1,
        id: "old",
        text: "前回",
      };
      local.get.mockImplementation(
        (keys: string[], callback: (items: unknown) => void) => {
          if (keys.includes("actionHistory")) {
            chromeStub.runtime.lastError =
              operation === "get" ? { message: "read failed" } : null;
            callback(operation === "get" ? {} : { actionHistory: [previous] });
            chromeStub.runtime.lastError = null;
            return;
          }
          callback({ openaiApiToken: "sk-test" });
        }
      );
      local.set.mockImplementation((_items: unknown, callback: () => void) => {
        chromeStub.runtime.lastError = { message: "write failed" };
        callback();
        chromeStub.runtime.lastError = null;
      });

      await runSummary();

      if (operation === "get") {
        expect(local.set).not.toHaveBeenCalledWith(
          expect.objectContaining({ actionHistory: expect.anything() }),
          expect.any(Function)
        );
      } else {
        expect(local.set).toHaveBeenCalledWith(
          {
            actionHistory: [
              expect.objectContaining({ text: "summary" }),
              previous,
            ],
          },
          expect.any(Function)
        );
      }
      const doc = dom.window.document;
      expect(
        doc.querySelector<HTMLTextAreaElement>('[data-testid="action-output"]')
          ?.value
      ).toBe("summary");
      expect(doc.body.textContent).toContain("履歴の保存に失敗しました");
    }
  );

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
    expect(output?.value).toBe("バックグラウンドの応答が不正です");
    expect(
      dom.window.document.querySelector('[data-testid="action-output-empty"]')
    ).toBeNull();
  });
});
