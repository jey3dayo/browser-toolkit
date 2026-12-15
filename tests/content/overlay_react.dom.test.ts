import { Result } from "@praha/byethrow";
import { JSDOM } from "jsdom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GlobalContentState } from "@/content/types";
import type { ContentRequest } from "@/content-script-messages";
import { flush } from "../helpers/async";
import { type ChromeStub, createChromeStub } from "../helpers/chromeStub";
import { inputValue } from "../helpers/forms";

const ELAPSED_LABEL_REGEX = /^\d+\.\d秒$/;

async function dispatchMessage(
  listener: (...args: unknown[]) => unknown,
  request: ContentRequest,
  window: Window
): Promise<void> {
  const sendResponse = vi.fn();
  listener(request, {}, sendResponse);
  await flush(window, 6);
}

describe("content overlay (React + Shadow DOM)", () => {
  const contentGlobal: typeof globalThis & {
    __MBU_CONTENT_STATE__?: GlobalContentState;
  } = globalThis;
  let dom: JSDOM;
  let listeners: Array<(...args: unknown[]) => unknown>;
  let chromeStub: ChromeStub;

  beforeEach(async () => {
    vi.resetModules();
    vi.stubGlobal("__MBU_CONTENT_STATE__", undefined);

    dom = new JSDOM("<!doctype html><html><body></body></html>", {
      url: "https://example.com/",
    });
    listeners = [];
    chromeStub = createChromeStub({ listeners });

    Object.defineProperty(dom.window.navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: vi.fn(() => Promise.resolve(undefined)),
      },
    });

    vi.stubGlobal("window", dom.window);
    vi.stubGlobal("document", dom.window.document);
    vi.stubGlobal("navigator", dom.window.navigator);
    vi.stubGlobal("chrome", chromeStub);

    await import("@/content/overlay-helpers");
  });

  afterEach(() => {
    try {
      contentGlobal.__MBU_CONTENT_STATE__?.overlayMount?.root.unmount();
      contentGlobal.__MBU_CONTENT_STATE__?.toastMount?.root.unmount();
    } finally {
      dom.window.close();
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    }
  });

  it("releases loading and page timers during fixture teardown", async ({
    onTestFinished,
  }) => {
    vi.useFakeTimers({
      toFake: ["setInterval", "clearInterval", "setTimeout", "clearTimeout"],
    });
    onTestFinished(() => {
      try {
        expect(vi.getTimerCount()).toBe(0);
      } finally {
        vi.useRealTimers();
      }
    });

    await import("@/content.ts");
    const [listener] = listeners;
    if (!listener) {
      throw new Error("missing message listener");
    }

    listener(
      {
        action: "showActionOverlay",
        mode: "text",
        source: "page",
        status: "loading",
        title: "Test",
      },
      {},
      vi.fn()
    );

    await vi.waitFor(() => {
      const host = dom.window.document.querySelector(
        "#browser-toolkit-overlay"
      );
      expect(
        host?.shadowRoot?.querySelector(".mbu-overlay-status-elapsed")
          ?.textContent
      ).toMatch(ELAPSED_LABEL_REGEX);
    });
    expect(vi.getTimerCount()).toBeGreaterThan(0);
  });

  it("mounts overlay idempotently across multiple initializations", async () => {
    await import("@/content.ts");
    expect(listeners.length).toBeGreaterThan(0);

    const request: ContentRequest = {
      action: "showActionOverlay",
      mode: "text",
      primary: "hello",
      source: "page",
      status: "ready",
      title: "Test",
    };

    await listeners.reduce<Promise<void>>(
      (previous, listener) =>
        previous.then(() => dispatchMessage(listener, request, dom.window)),
      Promise.resolve()
    );

    expect(
      dom.window.document.querySelectorAll("#browser-toolkit-overlay").length
    ).toBe(1);

    vi.resetModules();
    await import("@/content.ts");

    await listeners.reduce<Promise<void>>(
      (previous, listener) =>
        previous.then(() => dispatchMessage(listener, request, dom.window)),
      Promise.resolve()
    );

    expect(
      dom.window.document.querySelectorAll("#browser-toolkit-overlay").length
    ).toBe(1);
  });

  it.each([
    {
      errorKind: "token-missing",
      primary: "Missing credential",
      showsButton: true,
    },
    { primary: "Invalid Token", showsButton: false },
    { primary: "APIトークンが設定されていません", showsButton: false },
  ] as const)(
    "shows settings action: $showsButton for $primary",
    async ({ showsButton, ...failure }) => {
      await import("@/content.ts");
      const [listener] = listeners;
      if (!listener) {
        throw new Error("missing message listener");
      }

      await dispatchMessage(
        listener,
        {
          action: "showActionOverlay",
          mode: "text",
          source: "page",
          status: "error",
          title: "Test",
          ...failure,
        },
        dom.window
      );

      const shadow = dom.window.document.querySelector(
        "#browser-toolkit-overlay"
      )?.shadowRoot;
      const settingsButton = shadow?.querySelector<HTMLButtonElement>(
        "button.mbu-overlay-settings-link"
      );
      expect(shadow?.textContent).toContain(failure.primary);
      expect(Boolean(settingsButton)).toBe(showsButton);
    }
  );

  it("shows an error toast in the shadow root when clipboard write fails", async () => {
    await import("@/content.ts");
    const [listener] = listeners;
    if (!listener) {
      throw new Error("missing message listener");
    }

    const clipboard = dom.window.navigator.clipboard as unknown as {
      writeText: ReturnType<typeof vi.fn>;
    };
    clipboard.writeText.mockRejectedValueOnce(new Error("denied"));

    await dispatchMessage(
      listener,
      {
        action: "showActionOverlay",
        mode: "text",
        primary: "hello",
        source: "page",
        status: "ready",
        title: "Test",
      },
      dom.window
    );

    const host = dom.window.document.querySelector<HTMLDivElement>(
      "#browser-toolkit-overlay"
    );
    const shadow = host?.shadowRoot ?? null;
    expect(shadow).not.toBeNull();

    const copyButton = shadow?.querySelector<HTMLButtonElement>(
      '[data-testid="overlay-copy"]'
    );
    expect(copyButton).not.toBeNull();

    copyButton?.click();
    await flush(dom.window, 6);

    expect(shadow?.textContent).toContain("コピーに失敗しました");
    expect(
      shadow?.querySelector('[data-testid="overlay-copy"]')
    ).not.toBeNull();
    expect(
      dom.window.document.querySelector("#browser-toolkit-overlay")
    ).not.toBeNull();
  });

  it("hides the copy button while overlay is loading", async () => {
    await import("@/content.ts");
    const [listener] = listeners;
    if (!listener) {
      throw new Error("missing message listener");
    }

    await dispatchMessage(
      listener,
      {
        action: "showActionOverlay",
        mode: "text",
        source: "page",
        status: "loading",
        title: "Test",
      },
      dom.window
    );

    const host = dom.window.document.querySelector<HTMLDivElement>(
      "#browser-toolkit-overlay"
    );
    const shadow = host?.shadowRoot ?? null;
    expect(shadow).not.toBeNull();

    expect(shadow?.textContent).toContain("処理中…");
    expect(shadow?.querySelector('[data-testid="overlay-copy"]')).toBeNull();
  });

  it("renders the spec's 3x3 pixel-grid loader (9 cells) and an elapsed indicator while loading", async () => {
    await import("@/content.ts");
    const [listener] = listeners;
    if (!listener) {
      throw new Error("missing message listener");
    }

    await dispatchMessage(
      listener,
      {
        action: "showActionOverlay",
        mode: "text",
        source: "page",
        status: "loading",
        title: "Test",
      },
      dom.window
    );

    const host = dom.window.document.querySelector<HTMLDivElement>(
      "#browser-toolkit-overlay"
    );
    const shadow = host?.shadowRoot ?? null;
    expect(shadow).not.toBeNull();

    const statusRow = shadow?.querySelector(".mbu-overlay-status");
    expect(statusRow?.getAttribute("role")).toBe("status");

    const loaderGrid = shadow?.querySelector(".mbu-overlay-loader-grid");
    expect(loaderGrid?.getAttribute("aria-hidden")).toBe("true");
    expect(
      loaderGrid?.querySelectorAll(".mbu-overlay-loader-cell").length
    ).toBe(9);

    const elapsed = shadow?.querySelector(".mbu-overlay-status-elapsed");
    expect(elapsed?.getAttribute("aria-hidden")).toBe("true");
    expect(elapsed?.textContent).toMatch(ELAPSED_LABEL_REGEX);
  });

  it("removes the loader grid and elapsed indicator once status becomes ready", async () => {
    await import("@/content.ts");
    const [listener] = listeners;
    if (!listener) {
      throw new Error("missing message listener");
    }

    await dispatchMessage(
      listener,
      {
        action: "showActionOverlay",
        mode: "text",
        source: "page",
        status: "loading",
        title: "Test",
      },
      dom.window
    );

    await dispatchMessage(
      listener,
      {
        action: "showActionOverlay",
        mode: "text",
        primary: "hello",
        source: "page",
        status: "ready",
        title: "Test",
      },
      dom.window
    );

    const host = dom.window.document.querySelector<HTMLDivElement>(
      "#browser-toolkit-overlay"
    );
    const shadow = host?.shadowRoot ?? null;
    expect(shadow?.querySelector(".mbu-overlay-loader-grid")).toBeNull();
    expect(shadow?.querySelector(".mbu-overlay-status-elapsed")).toBeNull();
  });

  it("advances the elapsed time readout as time passes", async () => {
    let now = 0;
    vi.spyOn(performance, "now").mockImplementation(() => now);

    await import("@/content.ts");
    const [listener] = listeners;
    if (!listener) {
      throw new Error("missing message listener");
    }

    await dispatchMessage(
      listener,
      {
        action: "showActionOverlay",
        mode: "text",
        source: "page",
        status: "loading",
        title: "Test",
      },
      dom.window
    );

    const host = dom.window.document.querySelector<HTMLDivElement>(
      "#browser-toolkit-overlay"
    );
    const shadow = host?.shadowRoot ?? null;
    const elapsedBefore = shadow?.querySelector(
      ".mbu-overlay-status-elapsed"
    )?.textContent;
    expect(elapsedBefore).toBe("0.0秒");

    now = 5000;
    await new Promise((resolve) => setTimeout(resolve, 150));
    await flush(dom.window, 2);

    const elapsedAfter = shadow?.querySelector(
      ".mbu-overlay-status-elapsed"
    )?.textContent;
    expect(elapsedAfter).toBe("5.0秒");
  });

  it("resets the elapsed timer when a new loading request arrives mid-flight", async () => {
    let now = 0;
    vi.spyOn(performance, "now").mockImplementation(() => now);

    await import("@/content.ts");
    const [listener] = listeners;
    if (!listener) {
      throw new Error("missing message listener");
    }

    await dispatchMessage(
      listener,
      {
        action: "showActionOverlay",
        mode: "text",
        source: "page",
        status: "loading",
        title: "Test",
      },
      dom.window
    );

    const host = dom.window.document.querySelector<HTMLDivElement>(
      "#browser-toolkit-overlay"
    );
    const shadow = host?.shadowRoot ?? null;

    now = 5000;
    await new Promise((resolve) => setTimeout(resolve, 150));
    await flush(dom.window, 2);
    expect(
      shadow?.querySelector(".mbu-overlay-status-elapsed")?.textContent
    ).toBe("5.0秒");

    await dispatchMessage(
      listener,
      {
        action: "showActionOverlay",
        mode: "text",
        source: "page",
        status: "loading",
        title: "Test",
      },
      dom.window
    );

    expect(
      shadow?.querySelector(".mbu-overlay-status-elapsed")?.textContent
    ).toBe("0.0秒");
  });

  it("starts the elapsed timer from the request time, not from when the overlay module finishes loading", async () => {
    let now = 1000;
    vi.spyOn(performance, "now").mockImplementation(() => now);

    await import("@/content.ts");
    const [listener] = listeners;
    if (!listener) {
      throw new Error("missing message listener");
    }

    const sendResponse = vi.fn();
    listener(
      {
        action: "showActionOverlay",
        mode: "text",
        source: "page",
        status: "loading",
        title: "Test",
      },
      {},
      sendResponse
    );
    now = 3000;
    await flush(dom.window, 6);

    const host = dom.window.document.querySelector<HTMLDivElement>(
      "#browser-toolkit-overlay"
    );
    const shadow = host?.shadowRoot ?? null;

    await new Promise((resolve) => setTimeout(resolve, 150));
    await flush(dom.window, 2);

    expect(
      shadow?.querySelector(".mbu-overlay-status-elapsed")?.textContent
    ).toBe("2.0秒");
  });

  it("cycles overlay theme and persists it to storage", async () => {
    await import("@/content.ts");
    const [listener] = listeners;
    if (!listener) {
      throw new Error("missing message listener");
    }

    await dispatchMessage(
      listener,
      {
        action: "showActionOverlay",
        mode: "text",
        primary: "hello",
        source: "page",
        status: "ready",
        title: "Test",
      },
      dom.window
    );

    const host = dom.window.document.querySelector<HTMLDivElement>(
      "#browser-toolkit-overlay"
    );
    const shadow = host?.shadowRoot ?? null;
    expect(shadow).not.toBeNull();

    const themeButton = shadow?.querySelector<HTMLButtonElement>(
      '[data-testid="overlay-theme"]'
    );
    if (!themeButton) {
      throw new Error("overlay theme button not found");
    }

    expect(themeButton.getAttribute("aria-label")).toContain("自動");

    themeButton.click();
    await flush(dom.window, 6);

    const lastCall = chromeStub.storage.local.set.mock.calls.at(-1);
    expect(lastCall?.[0]).toEqual({ theme: "light" });
    expect(themeButton.getAttribute("aria-label")).toContain("ライト");
  });

  it("does not duplicate the source label in action overlay titles", async () => {
    await import("@/content.ts");
    const [listener] = listeners;
    if (!listener) {
      throw new Error("missing message listener");
    }

    await dispatchMessage(
      listener,
      {
        action: "showActionOverlay",
        mode: "text",
        primary: "hello",
        source: "page",
        status: "ready",
        title: "要約（ページ本文）",
      },
      dom.window
    );

    const host = dom.window.document.querySelector<HTMLDivElement>(
      "#browser-toolkit-overlay"
    );
    const shadow = host?.shadowRoot ?? null;
    expect(shadow).not.toBeNull();

    expect(shadow?.textContent).toContain("要約");
    expect(shadow?.textContent).toContain("ページ本文");
    expect(shadow?.textContent).not.toContain("要約（ページ本文）");
    expect(shadow?.textContent).not.toContain("要約（選択範囲）");
  });

  it("renders event overlay with table + quote, hides link-copy, and keeps pin next to close", async () => {
    await import("@/content.ts");
    const [listener] = listeners;
    if (!listener) {
      throw new Error("missing message listener");
    }

    await dispatchMessage(
      listener,
      {
        action: "showActionOverlay",
        calendarUrl: "https://calendar.google.com/",
        event: {
          description: "概要テキスト",
          end: "2026-05-04T19:00:00+09:00",
          location: "宮城・セキスイハイムスーパーアリーナ",
          start: "2026-05-04T16:00:00+09:00",
          title: "ゆず コンサート",
        },
        ics: "BEGIN:VCALENDAR\nEND:VCALENDAR",
        mode: "event",
        primary: "タイトル: test",
        secondary: "選択範囲:\n引用テキスト",
        source: "selection",
        status: "ready",
        title: "カレンダー登録する（選択範囲）",
      },
      dom.window
    );

    const host = dom.window.document.querySelector<HTMLDivElement>(
      "#browser-toolkit-overlay"
    );
    const shadow = host?.shadowRoot ?? null;
    expect(shadow).not.toBeNull();

    expect(shadow?.textContent).toContain("ゆず コンサート");
    expect(shadow?.textContent).toContain(
      "宮城・セキスイハイムスーパーアリーナ"
    );
    expect(shadow?.textContent).toContain("概要テキスト");

    const table = shadow?.querySelector("table");
    expect(table).not.toBeNull();

    const quote = shadow?.querySelector<HTMLElement>(".mbu-overlay-quote");
    expect(quote).not.toBeNull();
    expect(quote?.textContent).toContain("引用テキスト");

    const hasLinkCopyButton = Array.from(
      shadow?.querySelectorAll("button") ?? []
    ).some((btn) => btn.textContent?.includes("リンクコピー"));
    expect(hasLinkCopyButton).toBe(false);

    const actions = shadow?.querySelector<HTMLElement>(".mbu-overlay-actions");
    expect(actions).not.toBeNull();

    expect(actions?.querySelector('[data-testid="overlay-copy"]')).toBeNull();

    const bodyActions = shadow?.querySelector<HTMLElement>(
      ".mbu-overlay-body-actions"
    );
    expect(bodyActions).not.toBeNull();
    expect(
      bodyActions?.querySelector('[data-testid="overlay-copy"]')
    ).not.toBeNull();
    expect(bodyActions?.textContent).toContain(".ics");

    const pin = shadow?.querySelector<HTMLElement>(
      '[data-testid="overlay-pin"]'
    );
    const theme = shadow?.querySelector<HTMLElement>(
      '[data-testid="overlay-theme"]'
    );
    const close = shadow?.querySelector<HTMLElement>(
      '[data-testid="overlay-close"]'
    );
    expect(pin).not.toBeNull();
    expect(theme).not.toBeNull();
    expect(close).not.toBeNull();
    const buttons = Array.from(actions?.querySelectorAll("button") ?? []);
    const pinIndex = buttons.indexOf(pin as HTMLButtonElement);
    const themeIndex = buttons.indexOf(theme as HTMLButtonElement);
    const closeIndex = buttons.indexOf(close as HTMLButtonElement);
    expect(pinIndex).toBeGreaterThan(-1);
    expect(themeIndex).toBeGreaterThan(-1);
    expect(closeIndex).toBeGreaterThan(-1);
    expect(pinIndex).toBe(themeIndex - 1);
    expect(themeIndex).toBe(closeIndex - 1);

    expect(shadow?.textContent).not.toContain("（選択範囲）");
    expect(shadow?.textContent).toContain("選択範囲");
  });

  it("renders selection text as an auxiliary collapsed section in text mode", async () => {
    await import("@/content.ts");
    const [listener] = listeners;
    if (!listener) {
      throw new Error("missing message listener");
    }

    await dispatchMessage(
      listener,
      {
        action: "showActionOverlay",
        mode: "text",
        primary: "結果テキスト",
        secondary: "選択範囲:\n引用テキスト",
        source: "selection",
        status: "ready",
        title: "要約（選択範囲）",
      },
      dom.window
    );

    const host = dom.window.document.querySelector<HTMLDivElement>(
      "#browser-toolkit-overlay"
    );
    const shadow = host?.shadowRoot ?? null;
    expect(shadow).not.toBeNull();

    const aux = shadow?.querySelector<HTMLElement>(".mbu-overlay-aux");
    expect(aux).not.toBeNull();
    expect(
      shadow?.querySelector(".mbu-overlay-aux-summary")?.textContent
    ).toContain("選択したテキスト");

    const quote = shadow?.querySelector<HTMLElement>(".mbu-overlay-quote");
    expect(quote).not.toBeNull();
    expect(quote?.textContent).toContain("引用テキスト");

    const secondary = shadow?.querySelector<HTMLElement>(
      ".mbu-overlay-secondary-text"
    );
    expect(secondary?.textContent ?? "").not.toContain("引用テキスト");
  });

  it("renders follow-up chat messages through the message scroller contract", async () => {
    await import("@/content.ts");
    const [listener] = listeners;
    if (!listener) {
      throw new Error("missing message listener");
    }

    let resolveChat: ((value: unknown) => void) | null = null;
    chromeStub.runtime.sendMessage.mockImplementation((message: unknown) => {
      if (
        typeof message === "object" &&
        message !== null &&
        "action" in message &&
        message.action === "chatFollowUp"
      ) {
        return new Promise((resolve) => {
          resolveChat = resolve;
        });
      }
      return Promise.resolve({ ok: true });
    });

    await dispatchMessage(
      listener,
      {
        action: "showActionOverlay",
        mode: "text",
        primary: "最初の回答",
        source: "page",
        status: "ready",
        title: "Test",
      },
      dom.window
    );

    const host = dom.window.document.querySelector<HTMLDivElement>(
      "#browser-toolkit-overlay"
    );
    const shadow = host?.shadowRoot ?? null;
    expect(shadow).not.toBeNull();

    const textarea = shadow?.querySelector<HTMLTextAreaElement>(
      ".mbu-overlay-chat-input"
    );
    if (!textarea) {
      throw new Error("chat textarea not found");
    }
    inputValue(dom.window, textarea, "追加質問");
    await flush(dom.window, 2);

    const sendButton = shadow?.querySelector<HTMLButtonElement>(
      ".mbu-overlay-chat-input-row button"
    );
    expect(sendButton).not.toBeNull();
    expect(sendButton?.disabled).toBe(false);

    textarea.dispatchEvent(
      new dom.window.CompositionEvent("compositionstart", { bubbles: true })
    );
    for (const { isComposing, keyCode } of [
      { isComposing: true, keyCode: 13 },
      { isComposing: false, keyCode: 229 },
    ]) {
      const enter = new dom.window.KeyboardEvent("keydown", {
        bubbles: true,
        cancelable: true,
        isComposing,
        key: "Enter",
      });
      Object.defineProperty(enter, "keyCode", { value: keyCode });
      expect(textarea.dispatchEvent(enter)).toBe(true);
      expect(chromeStub.runtime.sendMessage).not.toHaveBeenCalled();
    }
    textarea.dispatchEvent(
      new dom.window.CompositionEvent("compositionend", { bubbles: true })
    );
    textarea.dispatchEvent(
      new dom.window.KeyboardEvent("keydown", {
        bubbles: true,
        cancelable: true,
        key: "Enter",
      })
    );
    await flush(dom.window, 6);

    const viewport = shadow?.querySelector<HTMLElement>(
      ".mbu-overlay-chat-scroller-viewport"
    );
    expect(viewport?.getAttribute("role")).toBe("region");
    expect(viewport?.getAttribute("aria-label")).toBe(
      "フォローアップの会話履歴"
    );

    const transcript = shadow?.querySelector<HTMLElement>(
      ".mbu-overlay-chat-messages"
    );
    expect(transcript?.getAttribute("role")).toBe("log");
    expect(transcript?.getAttribute("aria-busy")).toBe("true");

    const userItem = shadow?.querySelector<HTMLElement>(
      '[data-message-id="overlay-chat-message-0"]'
    );
    expect(userItem?.getAttribute("data-scroll-anchor")).toBe("true");
    expect(userItem?.textContent).toContain("追加質問");
    const userRoleLabel = userItem?.querySelector(".mbu-overlay-chat-role");
    expect(userRoleLabel?.classList.contains("mbu-visually-hidden")).toBe(true);
    expect(userRoleLabel?.textContent).toBe("あなた");

    const thinkingItem = shadow?.querySelector<HTMLElement>(
      '[data-message-id="overlay-chat-thinking"]'
    );
    expect(thinkingItem?.getAttribute("data-scroll-anchor")).toBe("false");
    expect(thinkingItem?.textContent).toContain("考え中…");
    expect(
      thinkingItem?.querySelectorAll(".mbu-overlay-loader-grid").length
    ).toBe(1);

    const jumpButton = shadow?.querySelector<HTMLButtonElement>(
      ".mbu-overlay-chat-scroller-button"
    );
    expect(jumpButton?.getAttribute("aria-label")).toBe("最新の応答へ移動");

    resolveChat?.(Result.succeed({ text: "追加回答" }));
    await flush(dom.window, 8);

    const assistantItem = shadow?.querySelector<HTMLElement>(
      '[data-message-id="overlay-chat-message-1"]'
    );
    expect(assistantItem?.getAttribute("data-scroll-anchor")).toBe("false");
    expect(assistantItem?.textContent).toContain("追加回答");
    expect(transcript?.getAttribute("aria-busy")).toBe("false");
    expect(
      shadow?.querySelector('[data-message-id="overlay-chat-thinking"]')
    ).toBeNull();
  });

  it("restores a failed question for editing and sends only completed turns with the retry", async () => {
    await import("@/content.ts");
    const [listener] = listeners;
    if (!listener) {
      throw new Error("missing message listener");
    }
    const errorMessage = "一時的に接続できません";
    chromeStub.runtime.sendMessage
      .mockResolvedValueOnce(Result.succeed({ text: "追加回答" }))
      .mockResolvedValueOnce(Result.fail(errorMessage))
      .mockResolvedValueOnce(Result.succeed({ text: "再送への回答" }));

    await dispatchMessage(
      listener,
      {
        action: "showActionOverlay",
        mode: "text",
        primary: "最初の回答",
        source: "page",
        status: "ready",
        title: "Test",
      },
      dom.window
    );

    const shadow = dom.window.document.querySelector(
      "#browser-toolkit-overlay"
    )?.shadowRoot;
    const textarea = shadow?.querySelector<HTMLTextAreaElement>(
      ".mbu-overlay-chat-input"
    );
    const sendButton = shadow?.querySelector<HTMLButtonElement>(
      ".mbu-overlay-chat-input-row button"
    );
    if (!(shadow && textarea && sendButton)) {
      throw new Error("chat composer controls not found");
    }

    const send = async (question: string) => {
      inputValue(dom.window, textarea, question);
      await flush(dom.window, 2);
      sendButton.click();
      await flush(dom.window, 6);
    };

    await send("最初の質問");
    await send(" 失敗した質問\n補足 ");

    const transcript = shadow.querySelector('[role="log"]');
    const errorNotice = shadow.querySelector('[role="alert"]');
    expect(errorNotice?.textContent ?? "").toContain(errorMessage);
    expect(transcript?.contains(errorNotice ?? null)).toBe(false);
    expect(transcript?.textContent).not.toContain("失敗した質問");
    expect(textarea.value).toBe(" 失敗した質問\n補足 ");
    expect(shadow.activeElement).toBe(textarea);

    textarea.dispatchEvent(
      new dom.window.KeyboardEvent("keydown", {
        bubbles: true,
        cancelable: true,
        key: "Enter",
        repeat: true,
      })
    );
    expect(chromeStub.runtime.sendMessage).toHaveBeenCalledTimes(2);

    await send("編集した質問");

    expect(chromeStub.runtime.sendMessage).toHaveBeenLastCalledWith({
      action: "chatFollowUp",
      context: "最初の回答",
      messages: [
        { content: "最初の質問", role: "user" },
        { content: "追加回答", role: "assistant" },
        { content: "編集した質問", role: "user" },
      ],
    });
    expect(shadow.querySelector('[role="alert"]')).toBeNull();
    expect(transcript?.textContent).toContain("再送への回答");
    expect(textarea.value).toBe("");
  });

  it("ignores a pending follow-up response after the primary text changes", async () => {
    await import("@/content.ts");
    const [listener] = listeners;
    if (!listener) {
      throw new Error("missing message listener");
    }

    let resolveChat: ((value: unknown) => void) | null = null;
    chromeStub.runtime.sendMessage.mockImplementation((message: unknown) => {
      if (
        typeof message === "object" &&
        message !== null &&
        "action" in message &&
        message.action === "chatFollowUp"
      ) {
        return new Promise((resolve) => {
          resolveChat = resolve;
        });
      }
      return Promise.resolve({ ok: true });
    });

    const showOverlay = (primary: string) =>
      dispatchMessage(
        listener,
        {
          action: "showActionOverlay",
          mode: "text",
          primary,
          source: "page",
          status: "ready",
          title: "Test",
        },
        dom.window
      );

    await showOverlay("最初の回答");

    const shadow =
      dom.window.document.querySelector<HTMLDivElement>(
        "#browser-toolkit-overlay"
      )?.shadowRoot ?? null;
    expect(shadow).not.toBeNull();

    const textarea = shadow?.querySelector<HTMLTextAreaElement>(
      ".mbu-overlay-chat-input"
    );
    if (!textarea) {
      throw new Error("chat textarea not found");
    }
    inputValue(dom.window, textarea, "追加質問");
    await flush(dom.window, 2);
    shadow
      ?.querySelector<HTMLButtonElement>(".mbu-overlay-chat-input-row button")
      ?.click();
    await flush(dom.window, 6);
    expect(shadow?.textContent).toContain("追加質問");

    await showOverlay("別の回答");
    await flush(dom.window, 6);

    resolveChat?.(Result.succeed({ text: "STALE" }));
    await flush(dom.window, 8);

    expect(shadow?.textContent).not.toContain("STALE");
    expect(
      shadow?.querySelectorAll("[data-message-id^='overlay-chat-message-']")
    ).toHaveLength(0);
  });
});
