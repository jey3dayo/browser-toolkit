import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vite-plus/test";
import { type ChromeStub, createChromeStub } from "../helpers/chromeStub";

const debugLogMock = vi.fn(async () => {});
const showErrorNotificationMock = vi.fn(async () => {});

vi.mock("@/utils/debug_log", () => ({
  debugLog: debugLogMock,
}));

vi.mock("@/utils/notifications", () => ({
  showErrorNotification: showErrorNotificationMock,
}));

describe("background: QR code context menu", () => {
  let chromeStub: ChromeStub;

  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    chromeStub = createChromeStub();
    vi.stubGlobal("chrome", chromeStub);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("falls back to pageUrl when tab.url is unavailable", async () => {
    const { handleQrCodeContextMenuClick } = await import(
      "@/background/context_menu_qrcode"
    );

    await handleQrCodeContextMenuClick({
      pageUrl: "https://example.com/fallback",
      tab: {},
      tabId: 12,
    });

    expect(chromeStub.tabs.sendMessage).toHaveBeenCalledWith(
      12,
      {
        action: "showQrCodeOverlay",
        url: "https://example.com/fallback",
      },
      expect.any(Function)
    );
  });

  it("notifies without messaging the tab when no URL is available", async () => {
    const { handleQrCodeContextMenuClick } = await import(
      "@/background/context_menu_qrcode"
    );

    await handleQrCodeContextMenuClick({
      tab: {},
      tabId: 56,
    });

    expect(showErrorNotificationMock).toHaveBeenCalled();
    expect(chromeStub.tabs.sendMessage).not.toHaveBeenCalled();
  });

  it("re-injects the content script and retries when the receiver is missing", async () => {
    let firstAttempt = true;
    chromeStub.tabs.sendMessage.mockImplementation(
      (
        _tabId: number,
        _message: unknown,
        callback?: (resp: unknown) => void
      ) => {
        if (firstAttempt) {
          firstAttempt = false;
          chromeStub.runtime.lastError = {
            message:
              "Could not establish connection. Receiving end does not exist.",
          };
          callback?.(undefined);
          chromeStub.runtime.lastError = null;
          return;
        }

        chromeStub.runtime.lastError = null;
        callback?.({ ok: true });
      }
    );

    const { handleQrCodeContextMenuClick } = await import(
      "@/background/context_menu_qrcode"
    );

    await handleQrCodeContextMenuClick({
      tab: { url: "https://example.com/retry" },
      tabId: 34,
    });

    expect(chromeStub.scripting.executeScript).toHaveBeenCalledWith({
      files: ["dist/content.js"],
      target: { tabId: 34 },
    });
    expect(chromeStub.tabs.sendMessage).toHaveBeenCalledTimes(2);
    expect(showErrorNotificationMock).not.toHaveBeenCalled();
  });

  it.each([
    { message: "Receiving end does not exist", shouldInject: true },
    { message: "The tab was closed", shouldInject: false },
  ])(
    "notifies when QR display fails with $message",
    async ({ message, shouldInject }) => {
      chromeStub.tabs.sendMessage.mockImplementationOnce(
        (_tabId: number, _message: unknown, callback: () => void) => {
          chromeStub.runtime.lastError = { message };
          callback();
          chromeStub.runtime.lastError = null;
        }
      );
      chromeStub.scripting.executeScript.mockRejectedValueOnce(
        new Error("Browser does not permit script injection")
      );
      const { handleQrCodeContextMenuClick } = await import(
        "@/background/context_menu_qrcode"
      );

      await handleQrCodeContextMenuClick({
        tab: { url: "chrome://settings/" },
        tabId: 34,
      });

      expect(chromeStub.tabs.sendMessage).toHaveBeenCalledOnce();
      expect(chromeStub.scripting.executeScript).toHaveBeenCalledTimes(
        Number(shouldInject)
      );
      expect(showErrorNotificationMock).toHaveBeenCalled();
    }
  );
});
