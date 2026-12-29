import { Result } from "@praha/byethrow";
import type { JSDOM } from "jsdom";
import { act } from "react";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vite-plus/test";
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

describe("popup Actions pane: event output", () => {
  let dom: JSDOM;
  let chromeStub: PopupChromeStub;
  const writeText = vi.fn(async () => undefined);

  beforeEach(async () => {
    vi.resetModules();
    writeText.mockClear();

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
                id: "custom:event",
                kind: "event",
                prompt: "",
                title: "イベント抽出",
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
        callback([{ id: 1, url: "https://example.com/" }]);
      }
    );

    chromeStub.runtime.sendMessage.mockImplementation(
      (message: unknown, callback: (resp: unknown) => void) => {
        chromeStub.runtime.lastError = null;
        const { action } = message as { action?: unknown };
        if (action === "runContextAction") {
          callback(
            Result.succeed({
              eventText: "予定: ミーティング",
              resultType: "event",
              source: "selection",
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
        writeText,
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

  it("displays the event text and copies it to the clipboard", async () => {
    const runButton = dom.window.document.querySelector<HTMLButtonElement>(
      'button[data-action-id="custom:event"]'
    );
    await act(async () => {
      runButton?.click();
      await flush(dom.window);
    });

    expect(
      dom.window.document.querySelector<HTMLTextAreaElement>(
        '[data-testid="action-output"]'
      )?.value
    ).toBe("予定: ミーティング");

    const copyButton = dom.window.document.querySelector<HTMLButtonElement>(
      '[data-testid="copy-output"]'
    );
    await act(async () => {
      copyButton?.click();
      await flush(dom.window);
    });

    expect(writeText).toHaveBeenCalledWith("予定: ミーティング");
  });
});
