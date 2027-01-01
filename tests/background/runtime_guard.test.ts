import { readFileSync } from "node:fs";
import { Result } from "@praha/byethrow";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vite-plus/test";
import { registerRuntimeMessageHandlers } from "@/background/runtime";
import { RUNTIME_GUARDS } from "@/background/runtime_guard";
import { runtimeHandlers } from "@/background/runtime_handlers";
import { t } from "@/i18n";
import { requestImageDownload } from "@/image-zoom/download-request";
import { type ChromeStub, createChromeStub } from "../helpers/chromeStub";

const EXTENSION_ID = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const EXTENSION_ROOT = `chrome-extension://${EXTENSION_ID}`;
const POPUP = { id: EXTENSION_ID, url: `${EXTENSION_ROOT}/popup.html#pane` };
const OPTIONS = {
  id: EXTENSION_ID,
  url: `${EXTENSION_ROOT}/options.html#pane`,
};
const SEARCH_PAGE = {
  frameId: 0,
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
  "exportSettings",
  "getDebugLogStats",
  "getDebugLogs",
  "importSettings",
  "runContextAction",
  "searchBlocklistMutate",
  "summarizeEvent",
] as const;
type GuardedAction = (typeof GUARDED_ACTIONS)[number];

const CONTENT_SCRIPT_ACTIONS = [
  "chatFollowUp",
  "downloadImage",
  "openPopupPane",
] as const;
type ContentScriptAction = (typeof CONTENT_SCRIPT_ACTIONS)[number];

const OVERLAY_CHAT_REQUEST = {
  action: "chatFollowUp",
  context: "要約の本文\n2 行目",
  messages: [
    { content: "もう少し詳しく", role: "user" },
    { content: "エラー: 応答の取得に失敗しました", role: "assistant" },
    { content: "もう一度お願いします", role: "user" },
  ],
};

const VALID_CONTENT_SCRIPT_REQUESTS: Record<
  ContentScriptAction,
  Record<string, unknown>[]
> = {
  chatFollowUp: [
    OVERLAY_CHAT_REQUEST,
    {
      action: "chatFollowUp",
      context: "",
      messages: [{ content: "", role: "user" }],
    },
    { action: "chatFollowUp", context: "本文".repeat(100_000), messages: [] },
  ],
  downloadImage: [
    {
      action: "downloadImage",
      url: "https://pbs.twimg.com/media/AbCdEfGh?format=jpg&name=large",
    },
    { action: "downloadImage", url: "" },
  ],
  openPopupPane: [
    { action: "openPopupPane", paneId: "pane-settings" },
    { action: "openPopupPane", paneId: "pane-search-blocklist" },
    { action: "openPopupPane", paneId: "not-a-real-pane" },
  ],
};

const INVALID_CONTENT_SCRIPT_REQUESTS: Record<
  ContentScriptAction,
  Record<string, unknown>[]
> = {
  chatFollowUp: [
    { ...OVERLAY_CHAT_REQUEST, extra: true },
    { ...OVERLAY_CHAT_REQUEST, messages: "hello" },
    { ...OVERLAY_CHAT_REQUEST, messages: { content: "a", role: "user" } },
    { ...OVERLAY_CHAT_REQUEST, messages: [null] },
    { ...OVERLAY_CHAT_REQUEST, messages: [{ content: "a", role: "system" }] },
    { ...OVERLAY_CHAT_REQUEST, messages: [{ content: "a" }] },
    { ...OVERLAY_CHAT_REQUEST, messages: [{ role: "user" }] },
    { ...OVERLAY_CHAT_REQUEST, messages: [{ content: 1, role: "user" }] },
    {
      ...OVERLAY_CHAT_REQUEST,
      messages: [{ content: "a", extra: true, role: "user" }],
    },
    { ...OVERLAY_CHAT_REQUEST, context: 1 },
    { action: "chatFollowUp", messages: OVERLAY_CHAT_REQUEST.messages },
    { action: "chatFollowUp", context: "a" },
  ],
  downloadImage: [
    { action: "downloadImage" },
    { action: "downloadImage", url: 1 },
    { action: "downloadImage", url: null },
    {
      action: "downloadImage",
      extra: true,
      url: "https://pbs.twimg.com/media/AbCdEfGh",
    },
  ],
  openPopupPane: [
    { action: "openPopupPane" },
    { action: "openPopupPane", paneId: 1 },
    { action: "openPopupPane", paneId: null },
    { action: "openPopupPane", extra: true, paneId: "pane-settings" },
  ],
};

const BLOB_UUID = "0b9d4c3e-6f1a-4c7e-9a52-3d8e1f2a4b6c";

const OTHER_EXTENSION_ROOT = `chrome-extension://${"c".repeat(32)}`;

const OVERLAY_SENDERS: Record<string, Record<string, unknown>> = {
  "about:blank page": {
    id: EXTENSION_ID,
    tab: { id: 7 },
    url: "about:blank",
  },
  "blob page created by an http origin": {
    id: EXTENSION_ID,
    tab: { id: 7 },
    url: `blob:http://localhost:3000/${BLOB_UUID}`,
  },
  "blob page created by an https origin": {
    id: EXTENSION_ID,
    tab: { id: 7 },
    url: `blob:https://example.com/${BLOB_UUID}`,
  },
  "data page": {
    id: EXTENSION_ID,
    tab: { id: 7 },
    url: "data:text/html,<p>a</p>",
  },
  "google search page": SEARCH_PAGE,
  "google.co.jp search page": {
    ...SEARCH_PAGE,
    url: "https://www.google.co.jp/search?q=example",
  },
  "http page with a port": {
    id: EXTENSION_ID,
    tab: { id: 7 },
    url: "http://localhost:3000/path?q=1#hash",
  },
  "https page": {
    id: EXTENSION_ID,
    tab: { id: 7 },
    url: "https://example.com/article",
  },
  "local file page": {
    id: EXTENSION_ID,
    tab: { id: 7 },
    url: "file:///Users/example/page.html",
  },
  "twitter.com page": {
    id: EXTENSION_ID,
    tab: { id: 7 },
    url: "https://twitter.com/example/status/1",
  },
  "x.com page": {
    id: EXTENSION_ID,
    tab: { id: 7 },
    url: "https://x.com/example/status/1",
  },
};

const NON_CONTENT_SCRIPT_SENDERS: Record<string, Record<string, unknown>> = {
  "empty sender": {},
  "extension id mismatch": {
    ...OVERLAY_SENDERS["https page"],
    id: "b".repeat(32),
  },
  "extension id missing": { tab: { id: 7 }, url: "https://example.com/" },
  "extension options page": OPTIONS,
  "extension options page opened in a tab": { ...OPTIONS, tab: { id: 7 } },
  "extension popup page": POPUP,
  "extension popup page opened in a tab": { ...POPUP, tab: { id: 7 } },
  "page of another extension": {
    id: EXTENSION_ID,
    tab: { id: 7 },
    url: `${OTHER_EXTENSION_ROOT}/popup.html`,
  },
  "page without tab": { id: EXTENSION_ID, url: "https://example.com/" },
  "page without url": { id: EXTENSION_ID, tab: { id: 7 } },
  "unlisted extension page": {
    id: EXTENSION_ID,
    tab: { id: 7 },
    url: `${EXTENSION_ROOT}/other.html`,
  },
  "unparsable url": { id: EXTENSION_ID, tab: { id: 7 }, url: "not a url" },
  "web page without extension id": {
    tab: { id: 7 },
    url: "https://example.com/",
  },
};

const VALID_REQUESTS: Record<GuardedAction, Record<string, unknown>[]> = {
  chatgptAuthState: [{ action: "chatgptAuthState" }],
  chatgptSignIn: [{ action: "chatgptSignIn" }],
  chatgptSignOut: [{ action: "chatgptSignOut" }],
  clearDebugLogs: [{ action: "clearDebugLogs" }],
  downloadDebugLogs: [{ action: "downloadDebugLogs" }],
  exportSettings: [{ action: "exportSettings" }],
  getDebugLogStats: [{ action: "getDebugLogStats" }],
  getDebugLogs: [{ action: "getDebugLogs" }],
  importSettings: [{ action: "importSettings", content: "{}" }],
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
    { action: "testAiToken", provider: "chatgpt" },
    { action: "testAiToken", provider: "anthropic", token: "dummy-token" },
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
  exportSettings: [{ action: "exportSettings", extra: true }],
  getDebugLogStats: [{ action: "getDebugLogStats", extra: true }],
  getDebugLogs: [{ action: "getDebugLogs", extra: true }],
  importSettings: [
    { action: "importSettings" },
    { action: "importSettings", content: 1 },
    { action: "importSettings", content: "{}", extra: true },
    {
      action: "importSettings",
      content: "a".repeat(5 * 1024 * 1024 + 1),
    },
  ],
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
    { action: "testAiToken", token: "dummy-token" },
    { action: "testAiToken", provider: "unknown" },
    { action: "testAiToken", provider: "openai", token: 1 },
    { action: "testAiToken", extra: true, provider: "openai" },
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
  "google search subframe": { ...SEARCH_PAGE, frameId: 4 },
  "google search without frame id": { ...SEARCH_PAGE, frameId: undefined },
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
  action: GuardedAction | ContentScriptAction,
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
  action: GuardedAction | ContentScriptAction,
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
  action: GuardedAction | ContentScriptAction,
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

  describe.each(CONTENT_SCRIPT_ACTIONS)("%s from content scripts", (action) => {
    it.each(Object.entries(OVERLAY_SENDERS))(
      "delivers valid requests from a %s",
      (_name, sender) => {
        for (const request of VALID_CONTENT_SCRIPT_REQUESTS[action]) {
          expectDelivered(action, request, sender);
          vi.restoreAllMocks();
        }
      }
    );

    it.each(Object.entries(NON_CONTENT_SCRIPT_SENDERS))(
      "rejects %s",
      (_name, sender) => {
        expectRejected(
          action,
          VALID_CONTENT_SCRIPT_REQUESTS[action][0],
          sender,
          t("background.runtime.forbiddenSender")
        );
      }
    );

    it("rejects malformed bodies from an allowed sender", () => {
      for (const request of INVALID_CONTENT_SCRIPT_REQUESTS[action]) {
        expectRejected(
          action,
          request,
          OVERLAY_SENDERS["https page"],
          t("background.runtime.invalidRequest")
        );
        vi.restoreAllMocks();
      }
    });
  });

  describe("downloadImage", () => {
    it("delivers the request that requestImageDownload sends from x.com", async () => {
      const sendMessage = vi.fn().mockResolvedValue({
        type: "Success",
        value: {},
      });
      Object.assign(chromeStub.runtime, { sendMessage });

      const result = await requestImageDownload(
        "https://pbs.twimg.com/media/AbCdEfGh?format=webp&name=large"
      );

      expect(Result.isSuccess(result)).toBe(true);
      const [request] = sendMessage.mock.calls[0];
      expectDelivered("downloadImage", request, OVERLAY_SENDERS["x.com page"]);
    });
  });

  it("rejects a registered handler without a guard before dispatch", () => {
    vi.spyOn(RUNTIME_GUARDS, "get").mockReturnValueOnce(undefined);
    expectRejected(
      "clearDebugLogs",
      { action: "clearDebugLogs" },
      POPUP,
      t("background.runtime.unknownAction")
    );
  });

  it("registers a guard for every runtime handler", () => {
    for (const action of Object.keys(runtimeHandlers)) {
      expect(RUNTIME_GUARDS.has(action), action).toBe(true);
    }
  });
});
