import type { JSDOM } from "jsdom";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PopupApp } from "@/popup/App";
import { flush } from "../helpers/async";
import { inputValue } from "../helpers/forms";
import {
  createPopupChromeStub,
  type PopupChromeStub,
} from "../helpers/popupChromeStub";
import { createPopupDom } from "../helpers/popupDom";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const SEARCH_ENGINES = [
  {
    enabled: true,
    id: "engine:alpha",
    name: "Alpha",
    urlTemplate: "https://a.test/?q={query}&t={title}&u={url}",
  },
  {
    enabled: false,
    id: "engine:off",
    name: "Off",
    urlTemplate: "https://off.test/?q={query}",
  },
  {
    enabled: true,
    encoding: "shift_jis",
    id: "engine:sjis",
    name: "Sjis",
    urlTemplate: "https://s.test/?q={query}",
  },
  {
    enabled: true,
    id: "engine:beta",
    name: "Beta",
    urlTemplate: "https://b.test/?q={query}",
  },
];

const SEARCH_ENGINE_GROUPS = [
  {
    enabled: true,
    engineIds: ["engine:beta", "engine:off", "engine:alpha"],
    id: "group:pair",
    name: "Pair",
  },
  {
    enabled: false,
    engineIds: ["engine:alpha"],
    id: "group:disabled",
    name: "DisabledGroup",
  },
  {
    enabled: true,
    engineIds: ["engine:off"],
    id: "group:only-off",
    name: "OnlyOff",
  },
];

describe("popup home search bar", () => {
  let dom: JSDOM;
  let chromeStub: PopupChromeStub;
  let root: Root;

  const createdUrls = (): string[] =>
    chromeStub.tabs.create.mock.calls.map(
      ([properties]: [{ url: string }]) => properties.url
    );

  const searchInput = (): HTMLInputElement => {
    const input = dom.window.document.querySelector<HTMLInputElement>(
      'input[type="search"]'
    );
    if (!input) {
      throw new Error("missing search input");
    }
    return input;
  };

  const type = async (value: string): Promise<void> => {
    await act(async () => {
      inputValue(dom.window, searchInput(), value);
      await flush(dom.window);
    });
  };

  const pressEnter = async (init: KeyboardEventInit = {}): Promise<void> => {
    await act(async () => {
      searchInput().dispatchEvent(
        new dom.window.KeyboardEvent("keydown", {
          bubbles: true,
          key: "Enter",
          ...init,
        })
      );
      await flush(dom.window);
    });
  };

  const searchButton = (label: string): HTMLButtonElement => {
    const button = Array.from(
      dom.window.document.querySelectorAll<HTMLButtonElement>(
        '[data-pane="pane-home"] button'
      )
    ).find((candidate) => candidate.textContent === label);
    if (!button) {
      throw new Error(`missing button: ${label}`);
    }
    return button;
  };

  const clickButton = async (label: string): Promise<void> => {
    await act(async () => {
      searchButton(label).click();
      await flush(dom.window);
    });
  };

  const mountPopup = async (
    sync: Record<string, unknown> = {
      searchEngineGroups: SEARCH_ENGINE_GROUPS,
      searchEngines: SEARCH_ENGINES,
    }
  ): Promise<void> => {
    chromeStub.storage.sync.get.mockImplementation(
      (_keys: unknown, callback?: (items: unknown) => void) => callback?.(sync)
    );
    chromeStub.tabs.query.mockImplementation(
      (_query: unknown, callback?: (tabs: unknown[]) => void) =>
        callback?.([
          { id: 7, title: "Page Title", url: "https://example.com/page" },
        ])
    );
    const rootEl = dom.window.document.getElementById("root");
    if (!rootEl) {
      throw new Error("missing #root");
    }
    root = createRoot(rootEl);
    await act(async () => {
      root.render(<PopupApp />);
      await flush(dom.window);
    });
  };

  beforeEach(() => {
    vi.resetModules();
    dom = createPopupDom("chrome-extension://test/popup.html");
    chromeStub = createPopupChromeStub();
    vi.stubGlobal("window", dom.window);
    vi.stubGlobal("document", dom.window.document);
    vi.stubGlobal("navigator", dom.window.navigator);
    vi.stubGlobal("chrome", chromeStub);
  });

  afterEach(() => {
    act(() => root.unmount());
    vi.unstubAllGlobals();
  });

  it("focuses the labelled search input as soon as the popup opens", async () => {
    await mountPopup();

    const input = searchInput();
    expect(dom.window.document.activeElement).toBe(input);
    expect(
      dom.window.document.querySelector(`label[for="${input.id}"]`)?.textContent
    ).toBe("検索語");
  });

  it("opens the first enabled engine on Enter with the active tab values", async () => {
    await mountPopup();

    await type("  東京 タワー ");
    await pressEnter();

    expect(createdUrls()).toEqual([
      `https://a.test/?q=${encodeURIComponent("東京 タワー")}&t=Page%20Title&u=${encodeURIComponent("https://example.com/page")}`,
    ]);
  });

  it("encodes the query for a Shift_JIS engine", async () => {
    await mountPopup();

    await type("あ");
    await clickButton("Sjis");

    expect(createdUrls()).toEqual(["https://s.test/?q=%82%A0"]);
  });

  it("does not open anything for Enter while an IME composition is in progress", async () => {
    await mountPopup();

    await type("とうきょう");
    await pressEnter({ isComposing: true });
    await pressEnter({ keyCode: 229 });

    expect(createdUrls()).toEqual([]);

    await pressEnter();

    expect(createdUrls()).toHaveLength(1);
  });

  it("does not open anything for a blank query and disables the buttons", async () => {
    await mountPopup();

    await type("   ");
    await pressEnter();

    expect(createdUrls()).toEqual([]);
    expect(searchButton("Alpha").disabled).toBe(true);
    expect(searchButton("Pair").disabled).toBe(true);
  });

  it("opens every enabled engine of a group in order and skips disabled engines", async () => {
    await mountPopup();

    await type("kw");
    await clickButton("Pair");

    expect(createdUrls()).toEqual([
      "https://b.test/?q=kw",
      "https://a.test/?q=kw&t=Page%20Title&u=https%3A%2F%2Fexample.com%2Fpage",
    ]);
  });

  it("lists only enabled engines and groups that still have an enabled engine", async () => {
    await mountPopup();

    const labels = Array.from(
      dom.window.document.querySelectorAll(
        '[data-pane="pane-home"] fieldset button'
      ),
      (button) => button.textContent
    );
    expect(labels).toEqual(["Alpha", "Sjis", "Beta", "Pair"]);
  });

  it("falls back to the default engines and groups when storage has none", async () => {
    await mountPopup({});

    await type("kw");
    await pressEnter();

    expect(createdUrls()).toEqual(["https://www.google.com/search?q=kw"]);
    expect(searchButton("Google")).toBeDefined();
    expect(searchButton("通販・価格比較").disabled).toBe(false);
  });
});
