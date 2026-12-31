import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vite-plus/test";
import type { SearchEngineGroup } from "@/search_engine_groups";
import type { SearchEngine } from "@/search_engine_types";

const ENGINES: SearchEngine[] = [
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
];

const GROUPS: SearchEngineGroup[] = [
  {
    enabled: true,
    engineIds: ["engine:sjis", "engine:off", "engine:missing", "engine:alpha"],
    id: "group:mixed",
    name: "Mixed",
  },
  {
    enabled: false,
    engineIds: ["engine:alpha"],
    id: "group:disabled",
    name: "Disabled",
  },
];

vi.mock("@/background/context_menu_storage", () => ({
  ensureSearchEngineGroupsInitialized: vi.fn(async () => GROUPS),
  ensureSearchEnginesInitialized: vi.fn(async () => ENGINES),
  ensureTextTemplatesInitialized: vi.fn(async () => []),
}));

vi.mock("@/utils/debug_log", () => ({
  debugLog: vi.fn(async () => {}),
}));

vi.mock("@/utils/notifications", () => ({
  showNotification: vi.fn(async () => {}),
}));

describe("background: search context menu handlers", () => {
  const tabsCreate = vi.fn(async (_properties: { url: string }) => ({}));
  const executeScript = vi.fn(async (_details: unknown) => [
    { result: undefined as string | undefined },
  ]);

  const createdUrls = (): string[] =>
    tabsCreate.mock.calls.map(([properties]) => properties.url);

  const createTab = (id: number): chrome.tabs.Tab => ({
    active: true,
    autoDiscardable: true,
    discarded: false,
    frozen: false,
    groupId: -1,
    highlighted: true,
    id,
    incognito: false,
    index: 0,
    pinned: false,
    selected: true,
    title: "T",
    url: "https://tab.test/",
    windowId: 1,
  });

  beforeEach(() => {
    vi.resetModules();
    tabsCreate.mockClear();
    executeScript.mockClear();
    vi.stubGlobal("chrome", {
      scripting: { executeScript },
      tabs: { create: tabsCreate },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("opens one enabled engine with the selection and the tab values", async () => {
    const { handleSearchEngineClick } = await import(
      "@/background/context_menu_handlers"
    );

    await handleSearchEngineClick(
      "engine:alpha",
      {
        editable: false,
        menuItemId: "x",
        pageUrl: "https://p.test/",
        selectionText: "あ い",
      },
      {
        active: true,
        autoDiscardable: true,
        discarded: false,
        frozen: false,
        groupId: -1,
        highlighted: true,
        id: 1,
        incognito: false,
        index: 0,
        pinned: false,
        selected: true,
        title: "T",
        url: "https://tab.test/",
        windowId: 1,
      }
    );

    expect(createdUrls()).toEqual([
      `https://a.test/?q=${encodeURIComponent("あ い")}&t=T&u=${encodeURIComponent("https://tab.test/")}`,
    ]);
  });

  it("falls back to the page URL and encodes Shift_JIS queries", async () => {
    const { handleSearchEngineClick } = await import(
      "@/background/context_menu_handlers"
    );
    const info = {
      editable: false,
      menuItemId: "x",
      pageUrl: "https://p.test/",
      selectionText: "あ",
    };

    await handleSearchEngineClick("engine:sjis", info);
    await handleSearchEngineClick("engine:alpha", info);

    expect(createdUrls()).toEqual([
      "https://s.test/?q=%82%A0",
      `https://a.test/?q=${encodeURIComponent("あ")}&t=&u=${encodeURIComponent("https://p.test/")}`,
    ]);
  });

  it("ignores disabled engines and empty selections", async () => {
    const { handleSearchEngineClick } = await import(
      "@/background/context_menu_handlers"
    );

    await handleSearchEngineClick("engine:off", {
      editable: false,
      menuItemId: "x",
      selectionText: "q",
    });
    await handleSearchEngineClick("engine:alpha", {
      editable: false,
      menuItemId: "x",
    });

    expect(createdUrls()).toEqual([]);
  });

  it("opens the enabled engines of a group in group order", async () => {
    const { handleBatchSearchClick } = await import(
      "@/background/context_menu_handlers"
    );

    await handleBatchSearchClick("group:mixed", {
      editable: false,
      menuItemId: "x",
      pageUrl: "https://p.test/",
      selectionText: "あ",
    });

    expect(createdUrls()).toEqual([
      "https://s.test/?q=%82%A0",
      `https://a.test/?q=${encodeURIComponent("あ")}&t=&u=${encodeURIComponent("https://p.test/")}`,
    ]);
  });

  it("reports only failed destinations without reopening successful tabs", async () => {
    const { handleBatchSearchClick } = await import(
      "@/background/context_menu_handlers"
    );
    const { showNotification } = await import("@/utils/notifications");
    tabsCreate
      .mockResolvedValueOnce({})
      .mockRejectedValueOnce(new Error("failed"));

    await handleBatchSearchClick("group:mixed", {
      editable: false,
      menuItemId: "x",
      selectionText: "private",
    });

    expect(createdUrls()).toEqual([
      "https://s.test/?q=%70%72%69%76%61%74%65",
      "https://a.test/?q=private&t=&u=",
    ]);
    expect(showNotification).toHaveBeenCalledWith({
      message: "Alpha",
      title: "開けなかった検索先",
    });
  });

  it("does not open a disabled group", async () => {
    const { handleBatchSearchClick } = await import(
      "@/background/context_menu_handlers"
    );

    await handleBatchSearchClick("group:disabled", {
      editable: false,
      menuItemId: "x",
      selectionText: "q",
    });

    expect(createdUrls()).toEqual([]);
  });

  it("opens one tab per non-empty line for multiline selections", async () => {
    const { handleSearchEngineClick } = await import(
      "@/background/context_menu_handlers"
    );

    await handleSearchEngineClick(
      "engine:alpha",
      {
        editable: false,
        menuItemId: "x",
        pageUrl: "https://p.test/",
        selectionText: "  first \r\n\r\n  second\t\n   \nthird\n",
      },
      {
        active: true,
        autoDiscardable: true,
        discarded: false,
        frozen: false,
        groupId: -1,
        highlighted: true,
        id: 1,
        incognito: false,
        index: 0,
        pinned: false,
        selected: true,
        title: "T",
        url: "https://tab.test/",
        windowId: 1,
      }
    );

    expect(createdUrls()).toEqual([
      `https://a.test/?q=first&t=T&u=${encodeURIComponent("https://tab.test/")}`,
      `https://a.test/?q=second&t=T&u=${encodeURIComponent("https://tab.test/")}`,
      `https://a.test/?q=third&t=T&u=${encodeURIComponent("https://tab.test/")}`,
    ]);
  });

  it("opens no tabs when the selection contains only blank lines", async () => {
    const { handleSearchEngineClick, handleBatchSearchClick } = await import(
      "@/background/context_menu_handlers"
    );
    const info = {
      editable: false,
      menuItemId: "x",
      selectionText: " \n\r\n\t ",
    };

    await handleSearchEngineClick("engine:alpha", info);
    await handleBatchSearchClick("group:mixed", info);

    expect(createdUrls()).toEqual([]);
  });

  it("opens batch tabs in query order then engine order", async () => {
    const { handleBatchSearchClick } = await import(
      "@/background/context_menu_handlers"
    );

    await handleBatchSearchClick("group:mixed", {
      editable: false,
      menuItemId: "x",
      pageUrl: "https://p.test/",
      selectionText: "one\r\ntwo",
    });

    expect(createdUrls()).toEqual([
      "https://s.test/?q=%6F%6E%65",
      `https://a.test/?q=one&t=&u=${encodeURIComponent("https://p.test/")}`,
      "https://s.test/?q=%74%77%6F",
      `https://a.test/?q=two&t=&u=${encodeURIComponent("https://p.test/")}`,
    ]);
  });

  it("reports a failed engine once even when it fails for multiple lines", async () => {
    const { handleBatchSearchClick } = await import(
      "@/background/context_menu_handlers"
    );
    const { showNotification } = await import("@/utils/notifications");
    vi.mocked(showNotification).mockClear();
    tabsCreate
      .mockResolvedValueOnce({})
      .mockRejectedValueOnce(new Error("failed"))
      .mockResolvedValueOnce({})
      .mockRejectedValueOnce(new Error("failed"));

    await handleBatchSearchClick("group:mixed", {
      editable: false,
      menuItemId: "x",
      selectionText: "a\nb",
    });

    expect(createdUrls()).toEqual([
      "https://s.test/?q=%61",
      "https://a.test/?q=a&t=&u=",
      "https://s.test/?q=%62",
      "https://a.test/?q=b&t=&u=",
    ]);
    expect(showNotification).toHaveBeenCalledTimes(1);
    expect(showNotification).toHaveBeenCalledWith({
      message: "Alpha",
      title: "開けなかった検索先",
    });
  });

  it("uses the multiline selection text injected from the page", async () => {
    const { handleSearchEngineClick } = await import(
      "@/background/context_menu_handlers"
    );
    executeScript
      .mockResolvedValueOnce([{ result: "one\ntwo" }])
      .mockResolvedValueOnce([{ result: "one\ntwo" }]);

    await handleSearchEngineClick(
      "engine:alpha",
      {
        editable: false,
        frameId: 7,
        menuItemId: "x",
        pageUrl: "https://p.test/",
        selectionText: "one two",
      },
      createTab(42)
    );
    await handleSearchEngineClick(
      "engine:alpha",
      {
        editable: false,
        menuItemId: "x",
        pageUrl: "https://p.test/",
        selectionText: "one two",
      },
      createTab(42)
    );

    expect(createdUrls()).toEqual([
      `https://a.test/?q=one&t=T&u=${encodeURIComponent("https://tab.test/")}`,
      `https://a.test/?q=two&t=T&u=${encodeURIComponent("https://tab.test/")}`,
      `https://a.test/?q=one&t=T&u=${encodeURIComponent("https://tab.test/")}`,
      `https://a.test/?q=two&t=T&u=${encodeURIComponent("https://tab.test/")}`,
    ]);
    expect(executeScript).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        target: { frameIds: [7], tabId: 42 },
      })
    );
    expect(executeScript).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        target: { frameIds: [0], tabId: 42 },
      })
    );
  });

  it("falls back to selectionText when executeScript rejects", async () => {
    const { handleSearchEngineClick } = await import(
      "@/background/context_menu_handlers"
    );
    const { debugLog } = await import("@/utils/debug_log");
    executeScript.mockRejectedValueOnce(new Error("cannot access"));

    await handleSearchEngineClick(
      "engine:alpha",
      {
        editable: false,
        menuItemId: "x",
        pageUrl: "https://p.test/",
        selectionText: "one\ntwo",
      },
      createTab(5)
    );

    expect(createdUrls()).toEqual([
      `https://a.test/?q=one&t=T&u=${encodeURIComponent("https://tab.test/")}`,
      `https://a.test/?q=two&t=T&u=${encodeURIComponent("https://tab.test/")}`,
    ]);
    expect(debugLog).toHaveBeenCalledWith(
      "resolveSelectionText",
      expect.any(String),
      expect.objectContaining({ frameId: 0, tabId: 5 }),
      "error"
    );
  });

  it("falls back to selectionText when executeScript returns an empty string", async () => {
    const { handleSearchEngineClick } = await import(
      "@/background/context_menu_handlers"
    );
    executeScript.mockResolvedValueOnce([{ result: "" }]);

    await handleSearchEngineClick(
      "engine:alpha",
      {
        editable: false,
        menuItemId: "x",
        pageUrl: "https://p.test/",
        selectionText: "one\ntwo",
      },
      createTab(5)
    );

    expect(createdUrls()).toEqual([
      `https://a.test/?q=one&t=T&u=${encodeURIComponent("https://tab.test/")}`,
      `https://a.test/?q=two&t=T&u=${encodeURIComponent("https://tab.test/")}`,
    ]);
  });

  it("uses the multiline injected selection text for batch search", async () => {
    const { handleBatchSearchClick } = await import(
      "@/background/context_menu_handlers"
    );
    executeScript.mockResolvedValueOnce([{ result: "one\ntwo" }]);

    await handleBatchSearchClick(
      "group:mixed",
      {
        editable: false,
        menuItemId: "x",
        pageUrl: "https://p.test/",
        selectionText: "one two",
      },
      createTab(9)
    );

    expect(createdUrls()).toEqual([
      "https://s.test/?q=%6F%6E%65",
      `https://a.test/?q=one&t=T&u=${encodeURIComponent("https://tab.test/")}`,
      "https://s.test/?q=%74%77%6F",
      `https://a.test/?q=two&t=T&u=${encodeURIComponent("https://tab.test/")}`,
    ]);
  });
});
