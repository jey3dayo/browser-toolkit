import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vite-plus/test";

import {
  clearDebugLogs,
  debugLog,
  getDebugLogStats,
  getDebugLogs,
} from "@/utils/debug_log";

describe("utils/debug_log", () => {
  beforeEach(() => {
    global.chrome = {
      storage: {
        local: {
          get: vi.fn((_keys, callback) => callback({ debugMode: false })),
          remove: vi.fn(),
          set: vi.fn((_data, callback) => callback?.()),
        },
      },
    } as any;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("errorレベルで構造化データを出すときも console.error には文字列だけ渡す", async () => {
    const consoleErrorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});
    const data = { reason: "copy failed", tabId: 123 };

    await debugLog("context", "action failed", data, "error");

    expect(consoleErrorSpy).toHaveBeenCalledTimes(1);
    expect(consoleErrorSpy).toHaveBeenCalledWith(
      '[ERROR] [context] action failed {"reason":"copy failed","tabId":123}'
    );
  });

  it("循環参照を含む構造化データでも console.error の追加引数にしない", async () => {
    const consoleErrorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});
    const data: { self?: unknown } = {};
    data.self = data;

    await debugLog("context", "action failed", data, "error");

    expect(consoleErrorSpy).toHaveBeenCalledTimes(1);
    expect(consoleErrorSpy).toHaveBeenCalledWith(
      '[ERROR] [context] action failed {"self":"[REDACTED]"}'
    );
  });

  it("token を含むデータは console 出力にも storage 保存にも平文で残らない", async () => {
    const setMock = vi.fn((_data, callback) => callback?.());
    global.chrome = {
      storage: {
        local: {
          get: vi.fn((keys, callback) => {
            if (Array.isArray(keys) && keys.includes("debugMode")) {
              callback({ debugMode: true });
              return;
            }
            callback({ debugLogs: [] });
          }),
          remove: vi.fn(),
          set: setMock,
        },
      },
    } as any;
    const consoleErrorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});
    const token = "sk-dummy-value-000";

    await debugLog("context", "action failed", { token }, "error");

    const consoleOutput = consoleErrorSpy.mock.calls[0]?.[0] as string;
    expect(consoleOutput).not.toContain(token);
    expect(consoleOutput).toContain("[REDACTED");

    expect(setMock).toHaveBeenCalledTimes(1);
    const savedLogs = setMock.mock.calls[0]?.[0]?.debugLogs;
    const savedContent = JSON.stringify(savedLogs);
    expect(savedContent).not.toContain(token);
    expect(savedContent).toContain("[REDACTED");
  });

  it("ネストしたオブジェクト内の token も redact される", async () => {
    const consoleErrorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});
    const token = "sk-dummy-value-111";

    await debugLog("context", "action failed", { request: { token } }, "error");

    const consoleOutput = consoleErrorSpy.mock.calls[0]?.[0] as string;
    expect(consoleOutput).not.toContain(token);
    expect(consoleOutput).toContain("[REDACTED");
  });

  it("同一オブジェクト参照の再登場でも token が平文で出ない", async () => {
    const consoleErrorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});
    const credentials = { chatgptToken: "TEST-FAKE-TOKEN" };

    await debugLog(
      "context",
      "action failed",
      { a: credentials, b: credentials },
      "error"
    );

    const consoleOutput = consoleErrorSpy.mock.calls[0]?.[0] as string;
    expect(consoleOutput).not.toContain("TEST-FAKE-TOKEN");
    expect(consoleOutput).toContain("[REDACTED len=15]");
    expect(consoleOutput).toContain('"b":"[REDACTED]"');
  });

  it("keeps recent debug entries when the log is full", async () => {
    const stored = Array.from({ length: 1000 }, (_, index) => ({
      message: `previous entry ${index}`,
    }));
    const retained = stored.slice(1);
    const set = vi.fn((_data: unknown, callback: () => void) => callback());
    vi.stubGlobal("chrome", {
      storage: {
        local: {
          get: vi.fn((_keys: unknown, callback: (value: unknown) => void) =>
            callback({ debugLogs: stored })
          ),
          set,
        },
      },
    });
    try {
      await debugLog("test", "latest entry", undefined, "debug", () => true);

      expect(set.mock.calls[0]?.[0]).toEqual({
        debugLogs: [
          ...retained,
          expect.objectContaining({ message: "latest entry" }),
        ],
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("redacts credentials and preserves useful data in a circular array", async () => {
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});
    const details: unknown[] = [
      {
        apiKey: "fixture-key",
        authorization: "fixture-auth",
        password: "fixture-password",
        secret: "fixture-secret",
      },
      "request failed",
    ];
    details.push(details);

    await debugLog("test", "operation failed", details, "error");

    const output = consoleError.mock.calls[0]?.[0];
    expect(output).toContain("request failed");
    expect(output).not.toContain("fixture-");
  });

  it("機微でないフィールドはそのまま残る", async () => {
    const consoleErrorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});

    await debugLog(
      "context",
      "action failed",
      { url: "https://example.com" },
      "error"
    );

    expect(consoleErrorSpy).toHaveBeenCalledWith(
      '[ERROR] [context] action failed {"url":"https://example.com"}'
    );
  });

  it("reports a callback-based storage write failure", async () => {
    vi.stubGlobal("chrome", {
      runtime: { lastError: { message: "Quota exceeded" } },
      storage: {
        local: {
          get: (_keys: string[], callback: (result: object) => void) =>
            callback({ debugMode: true }),
          set: (_data: object, callback: () => void) => callback(),
        },
      },
    });
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});
    const consoleWarn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      await debugLog("context", "event", undefined, "warn", () => true);
      expect(consoleWarn).toHaveBeenCalled();
      expect(consoleError).toHaveBeenCalledWith(
        "Failed to save debug log to storage:",
        new Error("Quota exceeded")
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("storage の get が失敗したとき getDebugLogs は reject する", async () => {
    vi.mocked(chrome.storage.local.get).mockRejectedValueOnce(
      new Error("storage unavailable")
    );

    await expect(getDebugLogs()).rejects.toThrow("storage unavailable");
  });

  it("storage の get が失敗したとき getDebugLogStats は 0 件扱いにせず reject する", async () => {
    vi.mocked(chrome.storage.local.get).mockRejectedValueOnce(
      new Error("storage unavailable")
    );

    await expect(getDebugLogStats()).rejects.toThrow("storage unavailable");
  });

  it("storage の remove が失敗したとき clearDebugLogs は reject する", async () => {
    vi.mocked(chrome.storage.local.remove).mockRejectedValueOnce(
      new Error("storage unavailable")
    );

    await expect(clearDebugLogs()).rejects.toThrow("storage unavailable");
  });

  it("拡張コンテキストが無効化されているときは失敗ログを出さずに黙って終わる", async () => {
    const consoleErrorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});
    global.chrome = {
      storage: {
        local: {
          get: vi.fn(() => {
            throw new Error("Extension context invalidated.");
          }),
          remove: vi.fn(),
          set: vi.fn(),
        },
      },
    } as any;

    await expect(
      debugLog("context", "some event", undefined, "debug")
    ).resolves.toBeUndefined();
    expect(consoleErrorSpy).not.toHaveBeenCalledWith(
      "Failed to check debug mode:",
      expect.anything()
    );
  });
});
