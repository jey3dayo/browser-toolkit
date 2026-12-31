import { JSDOM } from "jsdom";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import type { Theme } from "@/ui/theme";
import {
  loadStoredTheme,
  normalizeTheme,
  persistTheme,
  subscribeStoredTheme,
  themeFromHost,
} from "@/ui/themeStorage";

vi.mock("@/storage/helpers", () => ({
  storageLocalGet: vi.fn(),
}));

describe("normalizeTheme", () => {
  it("returns valid theme values as-is", () => {
    expect(normalizeTheme("light")).toBe("light");
    expect(normalizeTheme("dark")).toBe("dark");
    expect(normalizeTheme("auto")).toBe("auto");
  });

  it("returns auto for invalid values", () => {
    expect(normalizeTheme("invalid")).toBe("auto");
    expect(normalizeTheme(null)).toBe("auto");
    expect(normalizeTheme(undefined)).toBe("auto");
    expect(normalizeTheme(123)).toBe("auto");
  });
});

describe("loadStoredTheme", () => {
  it("loads stored dark theme correctly", async () => {
    const mockGet = vi.fn((_, callback) => callback({ theme: "dark" }));
    globalThis.chrome = {
      storage: {
        local: {
          get: mockGet,
        },
      },
    } as any;

    const { storageLocalGet } = await import("@/storage/helpers");
    const { Result } = await import("@praha/byethrow");

    vi.mocked(storageLocalGet).mockResolvedValue(
      Result.succeed({ theme: "dark" })
    );

    const theme = await loadStoredTheme("auto");
    expect(theme).toBe("dark");
    expect(storageLocalGet).toHaveBeenCalledWith(["theme"]);
  });

  it("returns fallback on storage failure", async () => {
    const mockGet = vi.fn();
    globalThis.chrome = {
      storage: {
        local: {
          get: mockGet,
        },
      },
    } as any;

    const { storageLocalGet } = await import("@/storage/helpers");
    const { Result } = await import("@praha/byethrow");

    vi.mocked(storageLocalGet).mockResolvedValue(Result.fail("Storage error"));

    const theme = await loadStoredTheme("dark");
    expect(theme).toBe("dark");
  });

  it("normalizes invalid stored values to auto", async () => {
    const mockGet = vi.fn((_, callback) => callback({ theme: "invalid" }));
    globalThis.chrome = {
      storage: {
        local: {
          get: mockGet,
        },
      },
    } as any;

    const { storageLocalGet } = await import("@/storage/helpers");
    const { Result } = await import("@praha/byethrow");

    vi.mocked(storageLocalGet).mockResolvedValue(
      Result.succeed({ theme: "invalid" as Theme })
    );

    const theme = await loadStoredTheme("light");
    expect(theme).toBe("auto");
  });

  it("returns fallback when chrome is undefined", async () => {
    const originalChrome = globalThis.chrome;
    (globalThis as any).chrome = undefined;

    const theme = await loadStoredTheme("dark");
    expect(theme).toBe("dark");

    globalThis.chrome = originalChrome;
  });

  it("returns fallback when chrome.storage.local is missing", async () => {
    const originalChrome = globalThis.chrome;
    globalThis.chrome = {
      storage: {},
    } as any;

    const theme = await loadStoredTheme("light");
    expect(theme).toBe("light");

    globalThis.chrome = originalChrome;
  });
});

describe("persistTheme", () => {
  it("persists theme to chrome.storage.local", async () => {
    const mockSet = vi.fn((_, callback) => callback());
    globalThis.chrome = {
      storage: {
        local: {
          set: mockSet,
        },
      },
    } as any;

    await persistTheme("dark");
    expect(mockSet).toHaveBeenCalledWith(
      { theme: "dark" },
      expect.any(Function)
    );
  });

  it("handles missing chrome API gracefully", async () => {
    const originalChrome = globalThis.chrome;
    (globalThis as any).chrome = undefined;

    await expect(persistTheme("dark")).resolves.toBeUndefined();

    globalThis.chrome = originalChrome;
  });
});

describe("stored theme subscriptions", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("delivers only local theme changes and stops after unsubscribe", () => {
    const listeners = new Set<
      Parameters<typeof chrome.storage.onChanged.addListener>[0]
    >();
    vi.stubGlobal("chrome", {
      storage: {
        onChanged: {
          addListener: listeners.add.bind(listeners),
          removeListener: listeners.delete.bind(listeners),
        },
      },
    });
    const onThemeChange = vi.fn();
    const unsubscribe = subscribeStoredTheme(onThemeChange);
    for (const listener of listeners) {
      listener({ theme: { newValue: "light" } }, "sync");
      listener({ unrelated: { newValue: "light" } }, "local");
      listener({ theme: { newValue: "dark" } }, "local");
      listener({ theme: { oldValue: "dark" } }, "local");
    }
    expect(onThemeChange.mock.calls).toEqual([["dark"], ["auto"]]);

    unsubscribe();
    for (const listener of listeners) {
      listener({ theme: { newValue: "light" } }, "local");
    }
    expect(onThemeChange).toHaveBeenCalledTimes(2);
  });

  it("can be subscribed and disposed outside Chrome", () => {
    vi.stubGlobal("chrome", undefined);
    const onThemeChange = vi.fn();

    subscribeStoredTheme(onThemeChange)();

    expect(onThemeChange).not.toHaveBeenCalled();
  });
});

it("uses only a recognized theme from a host attribute", () => {
  const dom = new JSDOM();
  try {
    const host = dom.window.document.createElement("div");
    host.dataset.theme = "dark";
    expect(themeFromHost(host)).toBe("dark");

    host.dataset.theme = "unrecognized";
    expect(themeFromHost(host)).toBe("auto");
    expect(themeFromHost(null)).toBe("auto");
  } finally {
    dom.window.close();
  }
});
