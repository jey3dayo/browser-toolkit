import { readFileSync } from "node:fs";
import { Result } from "@praha/byethrow";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { registerRuntimeMessageHandlers } from "@/background/runtime";
import { runtimeHandlers } from "@/background/runtime_handlers";
import { t } from "@/i18n";
import { type ChromeStub, createChromeStub } from "../helpers/chromeStub";

const EXTENSION_ID = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const EXTENSION_ROOT = `chrome-extension://${EXTENSION_ID}`;
const POPUP = { id: EXTENSION_ID, url: `${EXTENSION_ROOT}/popup.html#pane` };
const OPTIONS = {
  id: EXTENSION_ID,
  url: `${EXTENSION_ROOT}/options.html#pane`,
};
const SEARCH_PAGE = {
  id: EXTENSION_ID,
  tab: { id: 7 },
  url: "https://www.google.com/search?q=example",
};

const SELECTION_TARGET = {
  source: "selection",
  text: "2026-12-10 10:00 から会議",
  title: "Example page",
  url: "https://example.com/article",
};
const CONTENT_SCRIPT_PAGE_TARGET = {
  source: "page",
  text: "",
  title: "",
  url: "https://example.com/",
};
const PAGE_TARGET = { source: "page", text: "本文".repeat(100_000) };

const GUARDED_ACTIONS = [
  "testAiToken",
  "testOpenAiToken",
  "chatgptAuthState",
  "chatgptSignIn",
  "chatgptSignOut",
  "clearDebugLogs",
  "downloadDebugLogs",
  "getDebugLogStats",
  "getDebugLogs",
  "runContextAction",
  "searchBlocklistMutate",
  "summarizeEvent",
] as const;
type GuardedAction = (typeof GUARDED_ACTIONS)[number];

const VALID_REQUESTS: Record<GuardedAction, Record<string, unknown>[]> = {
  chatgptAuthState: [{ action: "chatgptAuthState" }],
  chatgptSignIn: [{ action: "chatgptSignIn" }],
  chatgptSignOut: [{ action: "chatgptSignOut" }],
  clearDebugLogs: [{ action: "clearDebugLogs" }],
  downloadDebugLogs: [{ action: "downloadDebugLogs" }],
  getDebugLogStats: [{ action: "getDebugLogStats" }],
  getDebugLogs: [{ action: "getDebugLogs" }],
  runContextAction: [
    {
      action: "runContextAction",
      actionId: "summarize",
      source: "popup",
      tabId: 12,
      target: SELECTION_TARGET,
    },
    {
      action: "runContextAction",
      actionId: "builtin-calendar",
      source: "popup",
      tabId: 12,
      target: PAGE_TARGET,
    },
    {
      action: "runContextAction",
      actionId: "translate",
      source: "popup",
      tabId: 12,
      target: CONTENT_SCRIPT_PAGE_TARGET,
    },
    { action: "runContextAction", actionId: "translate", tabId: 0 },
    {
      action: "runContextAction",
      actionId: "translate",
      source: "contextMenu",
      tabId: 3,
    },
  ],
  searchBlocklistMutate: [
    { action: "searchBlocklistMutate", op: "add", pattern: "*://a.test/*" },
    { action: "searchBlocklistMutate", op: "remove", ruleIds: ["rule-1"] },
    {
      action: "searchBlocklistMutate",
      op: "update",
      pattern: "*://b.test/*",
      ruleId: "rule-1",
    },
    { action: "searchBlocklistMutate", op: "purgeCorrupted" },
  ],
  summarizeEvent: [
    { action: "summarizeEvent", target: SELECTION_TARGET },
    { action: "summarizeEvent", target: PAGE_TARGET },
    { action: "summarizeEvent", target: CONTENT_SCRIPT_PAGE_TARGET },
  ],
  testAiToken: [
    { action: "testAiToken" },
    { action: "testAiToken", token: "dummy-token" },
  ],
  testOpenAiToken: [
    { action: "testOpenAiToken" },
    { action: "testOpenAiToken", token: "dummy-token" },
  ],
};

const INVALID_REQUESTS: Record<GuardedAction, Record<string, unknown>[]> = {
  chatgptAuthState: [{ action: "chatgptAuthState", extra: true }],
  chatgptSignIn: [{ action: "chatgptSignIn", extra: true }],
  chatgptSignOut: [{ action: "chatgptSignOut", extra: true }],
  clearDebugLogs: [{ action: "clearDebugLogs", extra: true }],
  downloadDebugLogs: [{ action: "downloadDebugLogs", extra: true }],
  getDebugLogStats: [{ action: "getDebugLogStats", extra: true }],
  getDebugLogs: [{ action: "getDebugLogs", extra: true }],
  runContextAction: [
    { action: "runContextAction", actionId: "a", extra: true, tabId: 1 },
    { action: "runContextAction", actionId: "a", tabId: "1" },
    { action: "runContextAction", actionId: "a", tabId: 1.5 },
    { action: "runContextAction", actionId: "a" },
    { action: "runContextAction", tabId: 1 },
    { action: "runContextAction", actionId: 1, tabId: 1 },
    { action: "runContextAction", actionId: "a", source: "page", tabId: 1 },
    { action: "runContextAction", actionId: "a", source: null, tabId: 1 },
    { action: "runContextAction", actionId: "a", tabId: 1, target: null },
    {
      action: "runContextAction",
      actionId: "a",
      tabId: 1,
      target: { source: "selection" },
    },
    {
      action: "runContextAction",
      actionId: "a",
      tabId: 1,
      target: { ...SELECTION_TARGET, source: "frame" },
    },
    {
      action: "runContextAction",
      actionId: "a",
      tabId: 1,
      target: { ...SELECTION_TARGET, extra: true },
    },
    {
      action: "runContextAction",
      actionId: "a",
      tabId: 1,
      target: { ...SELECTION_TARGET, url: 1 },
    },
  ],
  searchBlocklistMutate: [
    { action: "searchBlocklistMutate" },
    { action: "searchBlocklistMutate", op: "drop" },
    { action: "searchBlocklistMutate", op: "add" },
    { action: "searchBlocklistMutate", op: "add", pattern: 1 },
    { action: "searchBlocklistMutate", op: "remove", ruleIds: "rule-1" },
    { action: "searchBlocklistMutate", op: "remove", ruleIds: [1] },
    { action: "searchBlocklistMutate", op: "update", pattern: "*://a.test/*" },
    {
      action: "searchBlocklistMutate",
      extra: true,
      op: "purgeCorrupted",
    },
  ],
  summarizeEvent: [
    { action: "summarizeEvent" },
    { action: "summarizeEvent", target: null },
    { action: "summarizeEvent", target: { source: "page" } },
    { action: "summarizeEvent", target: { source: "tab", text: "a" } },
    { action: "summarizeEvent", target: { ...PAGE_TARGET, title: 1 } },
    { action: "summarizeEvent", target: { ...PAGE_TARGET, extra: true } },
    { action: "summarizeEvent", extra: true, target: PAGE_TARGET },
  ],
  testAiToken: [
    { action: "testAiToken", token: 1 },
    { action: "testAiToken", extra: true },
  ],
  testOpenAiToken: [
    { action: "testOpenAiToken", token: {} },
    { action: "testOpenAiToken", extra: true },
  ],
};

const FORBIDDEN_SENDERS: Record<string, Record<string, unknown>> = {
  "content script on an arbitrary https page": {
    id: EXTENSION_ID,
    tab: { id: 7 },
    url: "https://example.com/",
  },
  "empty sender": {},
  "extension id mismatch": { ...POPUP, id: "b".repeat(32) },
  "extension id missing": { url: POPUP.url },
  "extension page without url": { id: EXTENSION_ID },
  "unlisted extension page": {
    id: EXTENSION_ID,
    url: `${EXTENSION_ROOT}/other.html`,
  },
  "web page without extension id": { tab: { id: 7 }, url: SEARCH_PAGE.url },
};

const NON_SEARCH_SENDERS: Record<string, Record<string, unknown>> = {
  "google non-search path": {
    ...SEARCH_PAGE,
    url: "https://www.google.com/maps?q=example",
  },
  "google.co.jp subdomain lookalike": {
    ...SEARCH_PAGE,
    url: "https://www.google.co.jp.evil.test/search",
  },
  "host lookalike": {
    ...SEARCH_PAGE,
    url: "https://evil.test/www.google.com/search",
  },
  "non-google page": { ...SEARCH_PAGE, url: "https://example.com/search" },
  "plain http": { ...SEARCH_PAGE, url: "http://www.google.com/search?q=x" },
  "search page without tab": { id: EXTENSION_ID, url: SEARCH_PAGE.url },
  "unsupported google host": {
    ...SEARCH_PAGE,
    url: "https://mail.google.com/search",
  },
  "url with credentials": {
    ...SEARCH_PAGE,
    url: "https://user:pass@www.google.com/search",
  },
  "url with port": {
    ...SEARCH_PAGE,
    url: "https://www.google.com:8443/search",
  },
};

let chromeStub: ChromeStub;
let listeners: Array<(...args: unknown[]) => unknown>;

beforeEach(() => {
  listeners = [];
  chromeStub = createChromeStub({ listeners });
  Object.assign(chromeStub.runtime, {
    getURL: (page: string) => `${EXTENSION_ROOT}/${page}`,
    id: EXTENSION_ID,
  });
  vi.stubGlobal("chrome", chromeStub);
  registerRuntimeMessageHandlers();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function dispatch(
  action: GuardedAction,
  request: Record<string, unknown>,
  sender: Record<string, unknown>
) {
  const handler = vi.spyOn(runtimeHandlers, action).mockReturnValue(true);
  const sendResponse = vi.fn();
  const [listener] = listeners;
  const returnValue = listener(request, sender, sendResponse);
  return { handler, returnValue, sendResponse };
}

function expectDelivered(
  action: GuardedAction,
  request: Record<string, unknown>,
  sender: Record<string, unknown>
) {
  const { handler, returnValue, sendResponse } = dispatch(
    action,
    request,
    sender
  );
  expect(handler).toHaveBeenCalledTimes(1);
  expect(handler.mock.calls[0][0]).toEqual(request);
  expect(returnValue).toBe(true);
  expect(sendResponse).not.toHaveBeenCalled();
}

function expectRejected(
  action: GuardedAction,
  request: Record<string, unknown>,
  sender: Record<string, unknown>,
  message: string
) {
  const { handler, returnValue, sendResponse } = dispatch(
    action,
    request,
    sender
  );
  expect(handler).not.toHaveBeenCalled();
  expect(returnValue).toBe(false);
  expect(sendResponse).toHaveBeenCalledExactlyOnceWith(Result.fail(message));
}

describe("background: guarded runtime actions", () => {
  describe.each(GUARDED_ACTIONS)("%s", (action) => {
    it.each([
      ["popup", POPUP],
      ["options", OPTIONS],
    ])("delivers valid requests from the %s page", (_name, sender) => {
      for (const request of VALID_REQUESTS[action]) {
        expectDelivered(action, request, sender);
        vi.restoreAllMocks();
      }
    });

    it.each(Object.entries(FORBIDDEN_SENDERS))(
      "rejects %s",
      (_name, sender) => {
        expectRejected(
          action,
          VALID_REQUESTS[action][0],
          sender,
          t("background.runtime.forbiddenSender")
        );
      }
    );

    it("rejects malformed bodies from an allowed sender", () => {
      for (const request of INVALID_REQUESTS[action]) {
        expectRejected(
          action,
          request,
          POPUP,
          t("background.runtime.invalidRequest")
        );
        vi.restoreAllMocks();
      }
    });
  });

  describe("search blocklist content script sender", () => {
    it("delivers searchBlocklistMutate from a Google search page", () => {
      for (const request of VALID_REQUESTS.searchBlocklistMutate) {
        expectDelivered("searchBlocklistMutate", request, SEARCH_PAGE);
        vi.restoreAllMocks();
      }
      expectDelivered(
        "searchBlocklistMutate",
        VALID_REQUESTS.searchBlocklistMutate[0],
        { ...SEARCH_PAGE, url: "https://www.google.co.jp/search?q=example" }
      );
    });

    it("validates the body of requests from a Google search page", () => {
      expectRejected(
        "searchBlocklistMutate",
        { action: "searchBlocklistMutate", op: "add" },
        SEARCH_PAGE,
        t("background.runtime.invalidRequest")
      );
    });

    it.each(
      GUARDED_ACTIONS.filter((action) => action !== "searchBlocklistMutate")
    )("rejects %s from a Google search page", (action) => {
      expectRejected(
        action,
        VALID_REQUESTS[action][0],
        SEARCH_PAGE,
        t("background.runtime.forbiddenSender")
      );
    });

    it.each(Object.entries(NON_SEARCH_SENDERS))(
      "rejects searchBlocklistMutate from %s",
      (_name, sender) => {
        expectRejected(
          "searchBlocklistMutate",
          VALID_REQUESTS.searchBlocklistMutate[0],
          sender,
          t("background.runtime.forbiddenSender")
        );
      }
    );

    it("matches the manifest match patterns of the search blocklist script", () => {
      const manifest: {
        content_scripts: { js: string[]; matches: string[] }[];
      } = JSON.parse(readFileSync("manifest.json", "utf8"));
      const entry = manifest.content_scripts.find((script) =>
        script.js.includes("dist/search-blocklist.js")
      );
      expect(entry?.matches).toHaveLength(2);
      for (const pattern of entry?.matches ?? []) {
        const url = `${pattern.replace("*://", "https://").slice(0, -1)}?q=x`;
        expectDelivered(
          "searchBlocklistMutate",
          VALID_REQUESTS.searchBlocklistMutate[0],
          { ...SEARCH_PAGE, url }
        );
        vi.restoreAllMocks();
      }
    });
  });
});
