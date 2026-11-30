import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SyncStorageData } from "@/background/types";
import { createChromeStub } from "../helpers/chromeStub";

describe("background: text templates initialization", () => {
  let mockStorage: Partial<SyncStorageData>;
  let mockLocalStorage: Record<string, unknown>;

  beforeEach(() => {
    mockStorage = {};
    mockLocalStorage = { debugMode: false };
    const chromeStub = createChromeStub();
    vi.stubGlobal("chrome", {
      ...chromeStub,
      storage: {
        ...chromeStub.storage,
        local: {
          get: vi.fn((keys, callback) => {
            const keyList = Array.isArray(keys) ? keys : [String(keys)];
            const result: Record<string, unknown> = {};
            for (const key of keyList) {
              if (key in mockLocalStorage) {
                result[key] = mockLocalStorage[key];
              }
            }
            callback(result);
          }),
          remove: vi.fn((keys, callback) => {
            const keyList = Array.isArray(keys) ? keys : [String(keys)];
            for (const key of keyList) {
              delete mockLocalStorage[key];
            }
            callback?.();
          }),
          set: vi.fn((items, callback) => {
            Object.assign(mockLocalStorage, items);
            callback?.();
          }),
        },
        sync: {
          get: vi.fn((keys, callback) => {
            const result: Partial<SyncStorageData> = {};
            for (const key of keys as Array<keyof SyncStorageData>) {
              if (key in mockStorage) {
                result[key] = mockStorage[key];
              }
            }
            callback(result);
          }),
          set: vi.fn((items, callback) => {
            Object.assign(mockStorage, items);
            callback?.();
          }),
        },
      },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it("initializes default templates when textTemplates is undefined", async () => {
    mockStorage = {};

    const { refreshContextMenus } = await import(
      "@/background/context_menu_registry"
    );
    await expect(refreshContextMenus()).resolves.toBe(true);

    expect(chrome.storage.sync.set).toHaveBeenCalledWith(
      expect.objectContaining({
        textTemplates: expect.arrayContaining([
          expect.objectContaining({ id: "template:lgtm-0023a134" }),
          expect.objectContaining({
            id: "template:greptileai-review-390917b4",
          }),
          expect.objectContaining({
            id: "template:coderabbit-review-0f6905e9",
          }),
          expect.objectContaining({
            id: "template:greptileai-improve-49248104",
          }),
          expect.objectContaining({
            id: "template:greptileai-accept-56305a04",
          }),
        ]),
      }),
      expect.any(Function)
    );
  });

  it("preserves empty array when user deleted all templates", async () => {
    mockStorage = { textTemplates: [] };

    const { refreshContextMenus } = await import(
      "@/background/context_menu_registry"
    );
    await expect(refreshContextMenus()).resolves.toBe(true);

    const setCalls = (chrome.storage.sync.set as any).mock.calls;
    const templateSets = setCalls.filter((call: any) =>
      Object.hasOwn(call[0], "textTemplates")
    );

    expect(templateSets.length).toBe(0);
  });

  it("returns existing templates when they exist", async () => {
    const existingTemplates = [
      {
        content: "Custom content",
        hidden: false,
        id: "template:custom",
        title: "Custom Template",
      },
    ];
    mockStorage = { textTemplates: existingTemplates };

    const { refreshContextMenus } = await import(
      "@/background/context_menu_registry"
    );
    await expect(refreshContextMenus()).resolves.toBe(true);

    const setCalls = (chrome.storage.sync.set as any).mock.calls;
    const templateSets = setCalls.filter((call: any) =>
      Object.hasOwn(call[0], "textTemplates")
    );

    expect(templateSets.length).toBe(0);
  });
});
