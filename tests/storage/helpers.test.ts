import { Result } from "@praha/byethrow";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import {
  storageLocalGet,
  storageLocalSet,
  storageSyncGet,
} from "@/storage/helpers";

const NON_BLANK_TEXT = /\S/u;

type StorageArea = {
  get: ReturnType<typeof vi.fn>;
  set: ReturnType<typeof vi.fn>;
};

function createArea(items: Record<string, unknown>): StorageArea {
  return {
    get: vi.fn((_keys: string[], callback: (items: unknown) => void) => {
      callback(items);
    }),
    set: vi.fn((_items: unknown, callback: () => void) => {
      callback();
    }),
  };
}

function stubChrome(storage: { local?: StorageArea; sync?: StorageArea }) {
  vi.stubGlobal("chrome", {
    runtime: { lastError: undefined },
    storage,
  });
}

describe("storage helpers", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe("chrome.storage が使えないとき", () => {
    it("storageSyncGet は unavailable で失敗する", async () => {
      stubChrome({});

      const result = await storageSyncGet(["linkFormat"]);

      expect(result).toEqual(Result.fail({ type: "unavailable" }));
    });

    it("storageLocalGet は unavailable で失敗する", async () => {
      stubChrome({});

      const result = await storageLocalGet(["theme"]);

      expect(result).toEqual(Result.fail({ type: "unavailable" }));
    });

    it("storageLocalSet は unavailable で失敗する", async () => {
      stubChrome({});

      const result = await storageLocalSet({ theme: "dark" });

      expect(result).toEqual(Result.fail({ type: "unavailable" }));
    });

    it("chrome.storage 自体が無くても unavailable で失敗する", async () => {
      vi.stubGlobal("chrome", { runtime: { lastError: undefined } });

      expect(await storageSyncGet(["linkFormat"])).toEqual(
        Result.fail({ type: "unavailable" })
      );
      expect(await storageLocalGet(["theme"])).toEqual(
        Result.fail({ type: "unavailable" })
      );
      expect(await storageLocalSet({ theme: "dark" })).toEqual(
        Result.fail({ type: "unavailable" })
      );
    });
  });

  it("詳細のない同期読み取り障害を診断可能な失敗として返す", async () => {
    vi.stubGlobal("chrome", {
      runtime: { lastError: {} },
      storage: {
        local: createArea({}),
        sync: createArea({ linkFormat: "html" }),
      },
    });
    const result = await storageSyncGet(["linkFormat"]);
    expect(result).toMatchObject({
      error: {
        message: expect.stringMatching(NON_BLANK_TEXT),
        type: "runtime-error",
      },
      type: "Failure",
    });
  });

  it("ローカル保存の失敗理由を呼び出し側に伝える", async () => {
    const message = "Storage unavailable";
    vi.stubGlobal("chrome", {
      runtime: { lastError: { message } },
      storage: { local: createArea({}) },
    });
    const result = await storageLocalSet({ theme: "dark" });
    expect(result).toMatchObject({
      error: { message, type: "runtime-error" },
      type: "Failure",
    });
  });

  describe("chrome.storage が使えるとき", () => {
    it("storageSyncGet は読み出した値で成功する", async () => {
      stubChrome({
        local: createArea({}),
        sync: createArea({ linkFormat: "html" }),
      });

      const result = await storageSyncGet(["linkFormat"]);

      expect(result).toEqual(Result.succeed({ linkFormat: "html" }));
    });

    it("storageLocalGet は読み出した値で成功する", async () => {
      stubChrome({ local: createArea({ theme: "dark" }) });

      const result = await storageLocalGet(["theme"]);

      expect(result).toEqual(Result.succeed({ theme: "dark" }));
    });

    it("storageLocalSet は書き込んで成功する", async () => {
      const local = createArea({});
      stubChrome({ local });

      const result = await storageLocalSet({ theme: "dark" });

      expect(result).toEqual(Result.succeed(undefined));
      expect(local.set).toHaveBeenCalledWith(
        { theme: "dark" },
        expect.any(Function)
      );
    });

    it("lastError があると runtime-error で失敗する", async () => {
      vi.stubGlobal("chrome", {
        runtime: { lastError: { message: "boom" } },
        storage: { local: createArea({}) },
      });

      const result = await storageLocalGet(["theme"]);

      expect(result).toEqual(
        Result.fail({ message: "boom", type: "runtime-error" })
      );
    });
  });
});
