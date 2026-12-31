import { describe, expect, it, vi } from "vite-plus/test";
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

  it.each([
    { configured: undefined, deadline: API_FETCH_TIMEOUT_MS, label: "既定" },
    { configured: 5000, deadline: 5000, label: "カスタム" },
  ])(
    "$label の期限で中断し FetchTimeoutError を返す",
    async ({ configured, deadline }) => {
      vi.useFakeTimers();
      try {
        const mockFetch = vi.fn<typeof fetch>().mockImplementation(
          (_url, options) =>
            new Promise((_resolve, reject) => {
              options?.signal?.addEventListener("abort", () => {
                reject(new DOMException("aborted", "AbortError"));
              });
            })
        );

        const pending = fetchWithTimeout(
          mockFetch,
          "https://example.com",
          {},
          configured
        );
        const assertion = expect(pending).rejects.toThrow(FetchTimeoutError);
        await vi.advanceTimersByTimeAsync(deadline - 1);
        expect(mockFetch.mock.calls[0]?.[1]?.signal?.aborted).toBe(false);
        await vi.advanceTimersByTimeAsync(1);
        await assertion;
      } finally {
        vi.useRealTimers();
      }
    }
  );

  it("呼び出し側signalで中断された場合は元のAbortErrorをスローする", async () => {
    const callerController = new AbortController();
    const mockFetch = vi.fn<typeof fetch>().mockImplementation(
      (_url, options) =>
        new Promise((_resolve, reject) => {
          options?.signal?.addEventListener("abort", () => {
            reject(options.signal?.reason);
          });
        })
    );

    const pending = fetchWithTimeout(
      mockFetch,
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
        .fn<typeof fetch>()
        .mockRejectedValue(new DOMException("aborted", "AbortError"));
      callerController.abort();

      await expect(
        fetchWithTimeout(
          mockFetch,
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
});
