import { JSDOM } from "jsdom";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vite-plus/test";
import { getSummaryTargetText } from "@/content/summary-target";
import { createChromeStub } from "../helpers/chromeStub";

describe("legacy selection storage", () => {
  let dom: JSDOM;

  beforeEach(() => {
    dom = new JSDOM("<!doctype html><html><body>page body</body></html>", {
      url: "https://viewer.example/page",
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

  function stubCachedSelection(payload: Record<string, unknown>): void {
    chrome.storage.local.get.mockImplementation(
      (_keys: unknown, callback?: (items: unknown) => void) => {
        chrome.runtime.lastError = null;
        callback?.(payload);
      }
    );
  }

  it.each([
    { name: "matching origin", selectedTextOrigin: "https://viewer.example" },
    { name: "another origin", selectedTextOrigin: "https://other.example" },
    { name: "missing origin" },
    {
      name: "malformed timestamp",
      selectedTextOrigin: "https://viewer.example",
      timestamp: "invalid",
    },
    {
      name: "opaque file origin",
      selectedTextOrigin: "null",
      url: "file:///tmp/a.html",
    },
  ])(
    "ignores legacy selection storage with $name",
    ({ selectedTextOrigin, url, timestamp }) => {
      if (url) {
        dom.reconfigure({ url });
      }
      stubCachedSelection({
        selectedText: "legacy selection",
        selectedTextUpdatedAt: timestamp ?? Date.now(),
        ...(selectedTextOrigin === undefined ? {} : { selectedTextOrigin }),
      });

      expect(getSummaryTargetText()).toMatchObject({
        source: "page",
        url: url ?? "https://viewer.example/page",
      });
    }
  );
});
