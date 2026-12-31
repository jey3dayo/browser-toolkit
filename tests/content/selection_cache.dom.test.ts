import { JSDOM } from "jsdom";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vite-plus/test";
import {
  cacheCurrentSelection,
  getCachedSelection,
  setupSelectionCache,
} from "@/content/selection-cache";
import { getSummaryTargetText } from "@/content/summary-target";
import { createChromeStub } from "../helpers/chromeStub";

describe("document-local selection cache", () => {
  let dom: JSDOM;

  beforeEach(() => {
    dom = new JSDOM("<!doctype html><html><body></body></html>", {
      url: "https://attacker.example/page",
    });
    vi.stubGlobal("window", dom.window);
    vi.stubGlobal("document", dom.window.document);
    vi.stubGlobal("chrome", createChromeStub());
  });

  afterEach(() => {
    dom.window.close();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function selectText(text: string): void {
    const node = dom.window.document.body.appendChild(
      dom.window.document.createTextNode(text)
    );
    const range = dom.window.document.createRange();
    range.selectNodeContents(node);
    dom.window.getSelection()?.removeAllRanges();
    dom.window.getSelection()?.addRange(range);
  }

  it("reuses a recent selection after the live range disappears", () => {
    selectText("selected content");
    cacheCurrentSelection();
    dom.window.getSelection()?.removeAllRanges();

    expect(getSummaryTargetText()).toMatchObject({
      source: "selection",
      text: "selected content",
    });
    expect(chrome.storage.local.set).not.toHaveBeenCalled();
  });

  it("prefers the live range and bypasses both selections for a page request", () => {
    selectText("cached selection");
    cacheCurrentSelection();
    selectText("live selection");

    expect(getSummaryTargetText().text).toBe("live selection");
    expect(getSummaryTargetText({ ignoreSelection: true }).source).toBe("page");
  });

  it("expires a cached selection after 30 seconds", () => {
    const time = vi.spyOn(Date, "now").mockReturnValue(1000);
    selectText("old selection");
    cacheCurrentSelection();

    time.mockReturnValue(31_000);
    expect(getCachedSelection()).toBe("old selection");
    time.mockReturnValue(31_001);
    expect(getCachedSelection()).toBeNull();
  });

  it("discards the selection when an SPA changes to another article", () => {
    selectText("first article selection");
    cacheCurrentSelection();
    dom.window.getSelection()?.removeAllRanges();
    dom.window.history.pushState({}, "", "/another-article");

    expect(getSummaryTargetText().source).toBe("page");
  });

  it("does not share the selection with a different document at the same URL", () => {
    selectText("first document selection");
    cacheCurrentSelection();
    const url = dom.window.location.href;
    dom.window.close();
    dom = new JSDOM("<!doctype html><html><body></body></html>", { url });
    vi.stubGlobal("window", dom.window);
    vi.stubGlobal("document", dom.window.document);

    expect(getCachedSelection()).toBeNull();
  });

  it("keeps the cache cleared after an SPA returns to the original URL", () => {
    const navigation = new dom.window.EventTarget();
    Object.defineProperty(dom.window, "navigation", { value: navigation });
    setupSelectionCache();
    selectText("first article selection");
    cacheCurrentSelection();
    dom.window.getSelection()?.removeAllRanges();

    const originalUrl = dom.window.location.href;
    dom.window.history.pushState({}, "", "/another-article");
    navigation.dispatchEvent(new dom.window.Event("currententrychange"));
    dom.window.history.pushState({}, "", originalUrl);

    expect(getSummaryTargetText().source).toBe("page");
  });

  it("does not cache text from a synthetic mouseup", () => {
    setupSelectionCache();
    selectText("selected content");

    dom.window.document.dispatchEvent(
      new dom.window.MouseEvent("mouseup", { bubbles: true })
    );

    expect(getCachedSelection()).toBeNull();
  });

  it("does not overwrite the cached selection when nothing is selected", () => {
    const time = vi.spyOn(Date, "now").mockReturnValue(1000);
    selectText("previous selection");
    cacheCurrentSelection();
    dom.window.getSelection()?.removeAllRanges();

    time.mockReturnValue(20_000);
    cacheCurrentSelection();

    expect(getCachedSelection()).toBe("previous selection");
    time.mockReturnValue(32_000);
    expect(getCachedSelection()).toBeNull();
    expect(chrome.storage.local.set).not.toHaveBeenCalled();
  });

  it("keeps a file selection in its own document without persisting it", () => {
    dom.window.close();
    dom = new JSDOM("<!doctype html><html><body></body></html>", {
      url: "file:///tmp/b.html",
    });
    vi.stubGlobal("window", dom.window);
    vi.stubGlobal("document", dom.window.document);

    selectText("selected content");

    cacheCurrentSelection();

    expect(getCachedSelection()).toBe("selected content");
    expect(chrome.storage.local.set).not.toHaveBeenCalled();
  });

  it("drops the cached selection when the document is hidden by navigation", () => {
    setupSelectionCache();
    selectText("selected content");
    cacheCurrentSelection();

    dom.window.dispatchEvent(new dom.window.Event("pagehide"));

    expect(getCachedSelection()).toBeNull();
  });
});
