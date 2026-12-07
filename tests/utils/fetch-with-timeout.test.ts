import { describe, expect, it, vi } from "vitest";
import { API_FETCH_TIMEOUT_MS } from "@/constants/timeouts";
import { FetchTimeoutError } from "@/utils/custom-errors";
import { fetchWithTimeout } from "@/utils/fetch-with-timeout";

describe("fetchWithTimeout", () => {
  it("正常なレスポンスを返す", async () => {
    const mockFetch = vi.fn().mockResolvedValue(new Response("ok"));
    const response = await fetchWithTimeout(
      mockFetch as unknown as typeof fetch,
      "https://example.com",
      {},
      5000
    );
    expect(response.status).toBe(200);
    expect(mockFetch).toHaveBeenCalledWith("https://example.com", {
      signal: expect.any(AbortSignal),
    });
  });

  it("タイムアウト時にFetchTimeoutErrorをスロー", async () => {
    const mockFetch = vi.fn().mockImplementation(
      (_url, options) =>
        new Promise((_resolve, reject) => {
          const signal = options?.signal as AbortSignal | undefined;
          if (signal) {
            signal.addEventListener("abort", () => {
              const abortError = new Error("AbortError");
              abortError.name = "AbortError";
              reject(abortError);
            });
          }
          setTimeout(() => {}, 1000);
        })
    );

    await expect(
      fetchWithTimeout(
        mockFetch as unknown as typeof fetch,
        "https://example.com",
        {},
        10
      )
    ).rejects.toThrow(FetchTimeoutError);
  }, 2000);

  it("タイムアウトで中断された場合はAbortErrorをFetchTimeoutErrorに変換", async () => {
    vi.useFakeTimers();
    try {
      const mockFetch = vi.fn().mockImplementation(
        (_url, options) =>
          new Promise((_resolve, reject) => {
            options.signal.addEventListener("abort", () => {
              reject(new DOMException("aborted", "AbortError"));
            });
          })
      );

      const pending = fetchWithTimeout(
        mockFetch as unknown as typeof fetch,
        "https://example.com",
        {},
        5000
      );
      const assertion = expect(pending).rejects.toThrow(FetchTimeoutError);
      await vi.advanceTimersByTimeAsync(5000);
      await assertion;
    } finally {
      vi.useRealTimers();
    }
  });

  it("呼び出し側signalで中断された場合は元のAbortErrorをスローする", async () => {
    const callerController = new AbortController();
    const mockFetch = vi.fn().mockImplementation(
      (_url, options) =>
        new Promise((_resolve, reject) => {
          options.signal.addEventListener("abort", () => {
            reject(options.signal.reason);
          });
        })
    );

    const pending = fetchWithTimeout(
      mockFetch as unknown as typeof fetch,
      "https://example.com",
      { signal: callerController.signal },
      5000
    );
    const assertion = pending.then(
      () => null,
      (reason: unknown) => reason
    );
    callerController.abort();
    const thrown = await assertion;

    expect(thrown).toBe(callerController.signal.reason);
    expect(thrown).not.toBeInstanceOf(FetchTimeoutError);
  });

  it("呼び出し側signalで中断されたときタイマーを解除する", async () => {
    const clearTimeoutSpy = vi.spyOn(globalThis, "clearTimeout");
    try {
      const callerController = new AbortController();
      const mockFetch = vi
        .fn()
        .mockRejectedValue(new DOMException("aborted", "AbortError"));
      callerController.abort();

      await expect(
        fetchWithTimeout(
          mockFetch as unknown as typeof fetch,
          "https://example.com",
          { signal: callerController.signal },
          5000
        )
      ).rejects.toThrow("aborted");
      expect(clearTimeoutSpy).toHaveBeenCalled();
    } finally {
      clearTimeoutSpy.mockRestore();
    }
  });

  it("fetch自身が投げたAbortErrorはそのままスロー", async () => {
    const abortError = new DOMException("aborted", "AbortError");
    const mockFetch = vi.fn().mockRejectedValue(abortError);

    await expect(
      fetchWithTimeout(
        mockFetch as unknown as typeof fetch,
        "https://example.com",
        {},
        5000
      )
    ).rejects.toBe(abortError);
  });

  it("fetch自身が投げたTimeoutErrorはそのままスロー", async () => {
    const timeoutError = new DOMException("timeout", "TimeoutError");
    const mockFetch = vi.fn().mockRejectedValue(timeoutError);

    await expect(
      fetchWithTimeout(
        mockFetch as unknown as typeof fetch,
        "https://example.com",
        {},
        5000
      )
    ).rejects.toBe(timeoutError);
  });

  it("その他のエラーはそのままスロー", async () => {
    const networkError = new Error("Network error");
    const mockFetch = vi.fn().mockRejectedValue(networkError);

    await expect(
      fetchWithTimeout(
        mockFetch as unknown as typeof fetch,
        "https://example.com",
        {},
        5000
      )
    ).rejects.toThrow("Network error");
  });

  it("デフォルトタイムアウトは25秒", async () => {
    const setTimeoutSpy = vi.spyOn(globalThis, "setTimeout");
    try {
      const mockFetch = vi.fn().mockResolvedValue(new Response("ok"));
      await fetchWithTimeout(
        mockFetch as unknown as typeof fetch,
        "https://example.com",
        {}
      );
      expect(mockFetch).toHaveBeenCalled();
      expect(setTimeoutSpy).toHaveBeenCalledWith(
        expect.any(Function),
        API_FETCH_TIMEOUT_MS
      );
    } finally {
      setTimeoutSpy.mockRestore();
    }
  });

  it("カスタムタイムアウトを設定可能", async () => {
    const customTimeoutMs = 10_000;
    const setTimeoutSpy = vi.spyOn(globalThis, "setTimeout");
    try {
      const mockFetch = vi.fn().mockResolvedValue(new Response("ok"));
      await fetchWithTimeout(
        mockFetch as unknown as typeof fetch,
        "https://example.com",
        {},
        customTimeoutMs
      );
      expect(mockFetch).toHaveBeenCalled();
      expect(setTimeoutSpy).toHaveBeenCalledWith(
        expect.any(Function),
        customTimeoutMs
      );
    } finally {
      setTimeoutSpy.mockRestore();
    }
  });

  it("FetchTimeoutErrorのメッセージが正しい", () => {
    const error = new FetchTimeoutError(API_FETCH_TIMEOUT_MS);
    expect(error.message).toBe(
      "API呼び出しがタイムアウトしました（25秒）。テキストを短くして再試行してください。"
    );
    expect(error.name).toBe("FetchTimeoutError");
  });
});
