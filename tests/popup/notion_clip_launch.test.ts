import { Result } from "@praha/byethrow";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vite-plus/test";
import { takeNotionClipLaunch } from "@/popup/notion_clip_launch";
import {
  NOTION_CLIP_LAUNCH_KEY,
  NOTION_CLIP_LAUNCH_MAX_AGE_MS,
} from "@/schemas/notion_clip_launch";

const NOW = 1_700_000_000_000;
const LAUNCH = {
  requestedAt: NOW,
  tabId: 7,
  url: "https://example.com/article",
};
const ACTIVE_TAB = { id: LAUNCH.tabId, url: LAUNCH.url };

function stubChrome(stored: unknown, activeTab: unknown = ACTIVE_TAB) {
  const session = {
    get: vi.fn(() =>
      Promise.resolve(
        stored === undefined ? {} : { [NOTION_CLIP_LAUNCH_KEY]: stored }
      )
    ),
    remove: vi.fn(() => Promise.resolve()),
  };
  const tabs = { query: vi.fn(() => Promise.resolve([activeTab])) };
  vi.stubGlobal("chrome", { storage: { session }, tabs });
  return { session, tabs };
}

describe("takeNotionClipLaunch", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("hands over the recorded tab once while it is still the page in view", async () => {
    const { session, tabs } = stubChrome(LAUNCH);

    expect(await takeNotionClipLaunch()).toEqual(Result.succeed(LAUNCH.tabId));
    expect(session.remove).toHaveBeenCalledWith(NOTION_CLIP_LAUNCH_KEY);
    expect(tabs.query).toHaveBeenCalledWith({
      active: true,
      currentWindow: true,
    });
  });

  it("leaves storage untouched when nothing was recorded", async () => {
    const { session, tabs } = stubChrome(undefined);

    expect(await takeNotionClipLaunch()).toEqual(Result.succeed(null));
    expect(session.remove).not.toHaveBeenCalled();
    expect(tabs.query).not.toHaveBeenCalled();
  });

  it.each([
    {
      name: "the record is older than the limit",
      stored: {
        ...LAUNCH,
        requestedAt: NOW - NOTION_CLIP_LAUNCH_MAX_AGE_MS - 1,
      },
      tab: ACTIVE_TAB,
    },
    {
      name: "another tab is in view",
      stored: LAUNCH,
      tab: { id: 8, url: LAUNCH.url },
    },
    {
      name: "the tab moved to another page",
      stored: LAUNCH,
      tab: { id: LAUNCH.tabId, url: "https://example.com/next" },
    },
    {
      name: "the record is malformed",
      stored: { tabId: "7" },
      tab: ACTIVE_TAB,
    },
  ])("discards the launch when $name", async ({ stored, tab }) => {
    const { session } = stubChrome(stored, tab);

    expect(await takeNotionClipLaunch()).toEqual(Result.succeed(null));
    expect(session.remove).toHaveBeenCalledWith(NOTION_CLIP_LAUNCH_KEY);
  });

  it("accepts a launch recorded exactly at the age limit", async () => {
    stubChrome({
      ...LAUNCH,
      requestedAt: NOW - NOTION_CLIP_LAUNCH_MAX_AGE_MS,
    });

    expect(await takeNotionClipLaunch()).toEqual(Result.succeed(LAUNCH.tabId));
  });

  it("discards the launch when there is no active tab", async () => {
    const { session, tabs } = stubChrome(LAUNCH);
    tabs.query.mockResolvedValue([]);

    expect(await takeNotionClipLaunch()).toEqual(Result.succeed(null));
    expect(session.remove).toHaveBeenCalledWith(NOTION_CLIP_LAUNCH_KEY);
  });

  it.each(["get", "remove", "query"] as const)(
    "reports a %s failure instead of treating it as no launch",
    async (operation) => {
      const { session, tabs } = stubChrome(LAUNCH);
      const failingMethod =
        operation === "query" ? tabs.query : session[operation];
      const message = `${operation} unavailable`;
      failingMethod.mockRejectedValue(new Error(message));

      expect(await takeNotionClipLaunch()).toEqual(Result.fail(message));
    }
  );
});
