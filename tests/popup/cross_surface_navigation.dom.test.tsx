import { Result } from "@praha/byethrow";
import type { JSDOM } from "jsdom";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { safeParse } from "valibot";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PopupApp } from "@/popup/App";
import { NotionRequestSchema } from "@/schemas/notion";
import { flush } from "../helpers/async";
import {
  createPopupChromeStub,
  type PopupChromeStub,
} from "../helpers/popupChromeStub";
import { createPopupDom } from "../helpers/popupDom";
import { CONNECTION_ID, FORM, schema } from "./notion_pane_fixture";

const mocks = vi.hoisted(() => ({
  openOptionsPane: vi.fn(),
}));

vi.mock("@/popup/runtime", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/popup/runtime")>();
  return {
    ...actual,
    createPopupRuntime: () => ({
      ...actual.createPopupRuntime(),
      openOptionsPane: mocks.openOptionsPane,
    }),
  };
});

(
  globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

describe("popup cross-surface navigation", () => {
  let dom: JSDOM;
  let chromeStub: PopupChromeStub;

  beforeEach(() => {
    vi.resetModules();
    mocks.openOptionsPane.mockResolvedValue(Result.succeed());

    dom = createPopupDom("chrome-extension://test/popup.html#pane-actions");
    chromeStub = createPopupChromeStub();
    vi.stubGlobal("window", dom.window);
    vi.stubGlobal("document", dom.window.document);
    vi.stubGlobal("navigator", dom.window.navigator);
    vi.stubGlobal("chrome", chromeStub);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    mocks.openOptionsPane.mockReset();
  });

  it("opens the options page and closes the popup from the settings rail item", async () => {
    const close = vi
      .spyOn(dom.window, "close")
      .mockImplementation(() => undefined);

    const rootEl = dom.window.document.getElementById("root");
    if (!rootEl) {
      throw new Error("missing #root");
    }

    const root = createRoot(rootEl);
    await act(async () => {
      root.render(<PopupApp />);
      await flush(dom.window);
    });

    const settingsButton = dom.window.document.querySelector<HTMLButtonElement>(
      'aside.sidebar button[data-value="open-options"]'
    );
    expect(settingsButton).not.toBeNull();
    expect(settingsButton?.getAttribute("role")).not.toBe("tab");
    expect(settingsButton?.type).toBe("button");
    expect(
      settingsButton?.previousElementSibling?.classList.contains(
        "nav-group-separator"
      )
    ).toBe(true);

    await act(async () => {
      settingsButton?.click();
      await flush(dom.window);
    });

    expect(mocks.openOptionsPane).toHaveBeenCalledWith(
      "pane-settings",
      undefined
    );
    expect(close).toHaveBeenCalled();

    act(() => {
      root.unmount();
    });
  });

  it("selects a management pane in place on the options page", async () => {
    vi.unstubAllGlobals();
    dom = createPopupDom("chrome-extension://test/options.html#pane-settings");
    chromeStub = createPopupChromeStub();
    vi.stubGlobal("window", dom.window);
    vi.stubGlobal("document", dom.window.document);
    vi.stubGlobal("navigator", dom.window.navigator);
    vi.stubGlobal("chrome", chromeStub);

    const rootEl = dom.window.document.getElementById("root");
    if (!rootEl) {
      throw new Error("missing #root");
    }

    const root = createRoot(rootEl);
    await act(async () => {
      root.render(<PopupApp surface="options" />);
      await flush(dom.window);
    });

    const searchEnginesTab =
      dom.window.document.querySelector<HTMLButtonElement>(
        'aside.sidebar [role="tab"][data-value="pane-search-engines"]'
      );
    expect(searchEnginesTab).not.toBeNull();

    await act(async () => {
      searchEnginesTab?.click();
      await flush(dom.window);
    });

    expect(mocks.openOptionsPane).not.toHaveBeenCalled();
    expect(dom.window.location.hash).toBe("#pane-search-engines");
    expect(
      dom.window.document.querySelector('[data-pane="pane-search-engines"]')
    ).not.toBeNull();

    act(() => {
      root.unmount();
    });
  });

  it("opens Options with the Notion token focus from a popup without a token", async () => {
    const close = vi
      .spyOn(dom.window, "close")
      .mockImplementation(() => undefined);
    const rootEl = dom.window.document.getElementById("root");
    if (!rootEl) {
      throw new Error("missing #root");
    }
    chromeStub.runtime.sendMessage.mockImplementation((message, respond) => {
      const parsed = safeParse(NotionRequestSchema, message);
      respond(
        parsed.success && parsed.output.action === "notionReadForms"
          ? Result.succeed([])
          : { ok: true }
      );
    });
    dom.window.location.hash = "#pane-notion";
    const root = createRoot(rootEl);
    await act(async () => {
      root.render(<PopupApp />);
      await flush(dom.window);
    });
    const openSettings = Array.from(
      dom.window.document.querySelectorAll<HTMLButtonElement>(
        '[data-pane="pane-home"] button'
      )
    ).find((button) => button.textContent === "設定を開く");
    expect(openSettings?.textContent).toBe("設定を開く");
    await act(async () => {
      openSettings?.click();
      await flush(dom.window);
    });
    expect(mocks.openOptionsPane).toHaveBeenCalledWith("pane-notion", {
      focus: "notion-token",
      surface: "options",
    });
    expect(close).toHaveBeenCalled();
    act(() => {
      root.unmount();
    });
  });

  it("opens the Notion management pane in place on Options", async () => {
    const rootEl = dom.window.document.getElementById("root");
    if (!rootEl) {
      throw new Error("missing #root");
    }
    const root = createRoot(rootEl);
    await act(async () => {
      root.render(<PopupApp surface="options" />);
      await flush(dom.window);
    });
    const management = dom.window.document.querySelector<HTMLButtonElement>(
      'aside.sidebar [role="tab"][data-value="pane-notion"]'
    );
    await act(async () => {
      management?.click();
      await flush(dom.window);
    });
    expect(mocks.openOptionsPane).not.toHaveBeenCalled();
    expect(dom.window.location.hash).toBe("#pane-notion");
    expect(
      dom.window.document.querySelector('[data-testid="notion-token"]')
    ).not.toBeNull();
    act(() => {
      root.unmount();
    });
  });

  it("opens the form editor at the content section named in the Options hash", async () => {
    const rootEl = dom.window.document.getElementById("root");
    if (!rootEl) {
      throw new Error("missing #root");
    }
    const scrollIntoView = vi.fn<(this: Element) => void>();
    dom.window.HTMLElement.prototype.scrollIntoView = scrollIntoView;
    chromeStub.storage.local.get.mockImplementation((_keys, callback) => {
      callback?.({
        notionApiToken: "ntn_example_for_test",
        notionForms: [FORM],
      });
    });
    chromeStub.runtime.sendMessage.mockImplementation((message, respond) => {
      const parsed = safeParse(NotionRequestSchema, message);
      if (!parsed.success) {
        respond({ ok: true });
        return;
      }
      switch (parsed.output.action) {
        case "notionReadForms":
          respond(Result.succeed([FORM]));
          return;
        case "notionResolveDestinations":
          respond(
            Result.succeed(
              parsed.output.destinations.map((destination) => ({
                ...destination,
                connectionId: CONNECTION_ID,
                label: "記事一覧",
              }))
            )
          );
          return;
        case "notionGetDatabaseSchema":
          respond(Result.succeed(schema()));
          return;
        default:
          respond(Result.fail({ kind: "invalid-request" }));
      }
    });
    dom.window.location.hash = `#pane-notion?focus=notion-edit-form&form=${FORM.id}&section=content`;
    const root = createRoot(rootEl);
    await act(async () => {
      root.render(<PopupApp surface="options" />);
      await flush(dom.window);
    });
    const focused = dom.window.document.activeElement;
    expect(focused?.tagName).toBe("FIELDSET");
    expect(
      dom.window.document.getElementById(
        focused?.getAttribute("aria-labelledby") ?? ""
      )?.textContent
    ).toBe("本文");
    expect(scrollIntoView.mock.contexts.at(-1)).toBe(focused);
    act(() => {
      root.unmount();
    });
  });

  it("does not render a cross-surface rail item on the options page", async () => {
    const rootEl = dom.window.document.getElementById("root");
    if (!rootEl) {
      throw new Error("missing #root");
    }

    const root = createRoot(rootEl);
    await act(async () => {
      root.render(<PopupApp surface="options" />);
      await flush(dom.window);
    });

    expect(
      dom.window.document.querySelector(
        'aside.sidebar button[data-value="open-options"]'
      )
    ).toBeNull();

    act(() => {
      root.unmount();
    });
  });
});
