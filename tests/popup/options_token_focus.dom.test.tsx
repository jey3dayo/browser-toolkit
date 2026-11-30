import type { JSDOM } from "jsdom";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PopupApp } from "@/popup/App";
import { flush } from "../helpers/async";
import {
  createPopupChromeStub,
  type PopupChromeStub,
} from "../helpers/popupChromeStub";
import { createPopupDom } from "../helpers/popupDom";

(
  globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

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
        dom.window.document.querySelector(selector)
      );
      act(() => {
        root.unmount();
      });
    }
  );

  it("moves focus when the settings hash changes after the pane is rendered", async () => {
    mountDom("chrome-extension://test/options.html#pane-settings?focus=token");
    const root = await renderOptions();
    await act(async () => {
      dom.window.location.hash = "#pane-settings?focus=notion-forms";
      await flush(dom.window);
    });
    expect(dom.window.document.activeElement).toBe(
      dom.window.document.querySelector('[data-testid="notion-forms"]')
    );
    act(() => {
      root.unmount();
    });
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
