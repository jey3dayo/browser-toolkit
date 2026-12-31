import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vite-plus/test";
import { type ChromeStub, createChromeStub } from "../helpers/chromeStub";

describe("background: context menu", () => {
  let chromeStub: ChromeStub;

  beforeEach(() => {
    vi.resetModules();
    chromeStub = createChromeStub();
    vi.stubGlobal("chrome", chromeStub);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("refreshes context menus on installation", async () => {
    const registry = await import("@/background/context_menu_registry");
    const scheduleSpy = vi.spyOn(registry, "scheduleRefreshContextMenus");
    await import("@/background.ts");
    expect(scheduleSpy).not.toHaveBeenCalled();

    const onInstalledListener =
      chromeStub.runtime.onInstalled.addListener.mock.calls[0]?.[0];
    onInstalledListener?.({ reason: "install" });

    expect(scheduleSpy).toHaveBeenCalled();
    await scheduleSpy.mock.results[0]?.value;
  });

  it("attaches link format actions to the copy title/link submenu", async () => {
    const { scheduleRefreshContextMenus } = await import(
      "@/background/context_menu_registry"
    );
    await scheduleRefreshContextMenus();

    const items = chromeStub.contextMenus.create.mock.calls.map(
      ([item]) => item
    );
    const linkItems = items.filter(
      (item) =>
        typeof item.id === "string" && item.id.startsWith("mbu-copy-link:")
    );

    expect(linkItems.length).toBeGreaterThan(0);
    for (const item of linkItems) {
      expect(item.parentId).toBe("mbu-copy-title-link");
    }
  });
});
