import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  NOTION_CLIP_COMMAND,
  NOTION_CLIP_LAUNCH_KEY,
} from "@/schemas/notion_clip_launch";
import { createChromeStub } from "../helpers/chromeStub";

const NOW = 1_700_000_000_000;
const TAB = {
  id: 7,
  title: "Article",
  url: "https://example.com/article",
  windowId: 3,
};

function createState() {
  const chrome = createChromeStub();
  return Object.assign(chrome, {
    runtime: Object.assign(chrome.runtime, {
      getURL: vi.fn((path: string) => `chrome-extension://test/${path}`),
    }),
  });
}

describe("Notion clip launch", () => {
  let chrome: ReturnType<typeof createState>;

  async function storedLaunch(): Promise<unknown> {
    const stored = await chrome.storage.session.get(NOTION_CLIP_LAUNCH_KEY);
    return stored[NOTION_CLIP_LAUNCH_KEY];
  }

  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    chrome = createState();
    vi.stubGlobal("chrome", chrome);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("records the launch tab before opening the popup in its window", async () => {
    const recordedAtOpen: unknown[] = [];
    chrome.action.openPopup.mockImplementation(async () => {
      recordedAtOpen.push(await storedLaunch());
    });
    const { launchNotionClip } = await import(
      "@/background/notion_clip_launch"
    );

    await launchNotionClip(TAB);

    const launch = { requestedAt: NOW, tabId: TAB.id, url: TAB.url };
    expect(recordedAtOpen).toEqual([launch]);
    expect(chrome.action.openPopup).toHaveBeenCalledWith({
      windowId: TAB.windowId,
    });
    expect(chrome.notifications.create).not.toHaveBeenCalled();
  });

  it("keeps the launch and tells the user to open the popup when openPopup is rejected", async () => {
    chrome.action.openPopup.mockRejectedValue(
      new Error("Could not find an active browser window.")
    );
    const { launchNotionClip } = await import(
      "@/background/notion_clip_launch"
    );

    await launchNotionClip(TAB);

    expect(await storedLaunch()).toEqual({
      requestedAt: NOW,
      tabId: TAB.id,
      url: TAB.url,
    });
    expect(chrome.notifications.create).toHaveBeenCalledTimes(1);
    expect(chrome.notifications.create).toHaveBeenCalledWith(
      expect.objectContaining({
        message: expect.stringContaining("ツールバー"),
        title: "Notion に保存",
      })
    );
  });

  it("falls back to the same record when openPopup is not available", async () => {
    Object.assign(chrome.action, { openPopup: undefined });
    const { launchNotionClip } = await import(
      "@/background/notion_clip_launch"
    );

    await launchNotionClip(TAB);

    expect(await storedLaunch()).toMatchObject({ tabId: TAB.id });
    expect(chrome.notifications.create).toHaveBeenCalledTimes(1);
  });

  it("targets the active tab of the last focused window when the shortcut carries no tab", async () => {
    chrome.tabs.query.mockResolvedValue([TAB]);
    const { registerNotionClipCommand } = await import(
      "@/background/notion_clip_launch"
    );
    registerNotionClipCommand();
    const [[onCommand]] = chrome.commands.onCommand.addListener.mock.calls;

    onCommand("another-command", TAB);
    await vi.runAllTimersAsync();
    expect(chrome.action.openPopup).not.toHaveBeenCalled();

    onCommand(NOTION_CLIP_COMMAND, undefined);
    await vi.runAllTimersAsync();

    expect(chrome.tabs.query).toHaveBeenCalledWith({
      active: true,
      lastFocusedWindow: true,
    });
    expect(await storedLaunch()).toMatchObject({ tabId: TAB.id, url: TAB.url });
    expect(chrome.action.openPopup).toHaveBeenCalledWith({
      windowId: TAB.windowId,
    });
  });

  it("does nothing when no tab can be the clip target", async () => {
    chrome.tabs.query.mockResolvedValue([]);
    const { launchNotionClip } = await import(
      "@/background/notion_clip_launch"
    );

    await launchNotionClip();

    expect(await storedLaunch()).toBeUndefined();
    expect(chrome.action.openPopup).not.toHaveBeenCalled();
    expect(chrome.notifications.create).not.toHaveBeenCalled();
  });
});
