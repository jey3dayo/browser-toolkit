import type { JSDOM } from "jsdom";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PopupApp } from "@/popup/App";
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

  it("deep-links to the form name and protects edits when leaving the pane", async () => {
    mountDom(
      "chrome-extension://test/options.html#pane-notion?focus=notion-new-form"
    );
    chromeStub.storage.local.get.mockImplementation((_keys, callback) => {
      callback({ notionApiToken: "ntn_example_for_test" });
    });
    const root = await renderOptions();
    const name = dom.window.document.querySelector<HTMLInputElement>(
      '[data-pane="pane-notion"] input[required]'
    );
    expect(name).not.toBeNull();
    expect(dom.window.document.activeElement).toBe(name);
    if (!name) {
      throw new Error("Missing form name");
    }
    const settingsTab = dom.window.document.querySelector<HTMLButtonElement>(
      '[role="tab"][data-value="pane-settings"]'
    );
    expect(settingsTab).not.toBeNull();
    await act(async () => {
      inputValue(dom.window, name, "編集中");
      await flush(dom.window);
    });
    await act(async () => {
      dom.window.location.hash = "#pane-actions?focus=token";
      dom.window.dispatchEvent(new dom.window.HashChangeEvent("hashchange"));
      await flush(dom.window);
    });
    let dialog = dom.window.document.querySelector('[role="dialog"]');
    expect(dialog?.textContent).toContain("編集に戻る");
    const keepEditing = dialog?.querySelector("button");
    expect(keepEditing?.textContent).toBe("編集に戻る");
    await act(async () => {
      keepEditing?.click();
      await flush(dom.window);
    });
    expect(dom.window.location.hash).toBe("#pane-notion");
    expect(name.value).toBe("編集中");
    expect(dom.window.document.activeElement).toBe(name);
    await act(async () => {
      settingsTab?.click();
      await flush(dom.window);
    });
    dialog = dom.window.document.querySelector('[role="dialog"]');
    const discard = dialog?.querySelector("button:last-child");
    expect(discard?.textContent).toBe("破棄して移動");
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
