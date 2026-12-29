import { Result } from "@praha/byethrow";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import {
  coerceCopyTitleLinkFailure,
  loadCopyTitleLinkFailure,
  takeCopyTitleLinkRecovery,
} from "@/popup/copy-title-link-failure";
import { createPopupRuntime } from "@/popup/runtime";
import type { CopyTitleLinkFailure } from "@/storage/types";

describe("coerceCopyTitleLinkFailure", () => {
  it("parses valid CopyTitleLinkFailure data", () => {
    const validData = {
      error: "Clipboard write failed",
      format: "text",
      occurredAt: Date.now(),
      pageTitle: "Test Page",
      pageUrl: "https://example.com",
      tabId: 123,
      text: "Test Page\nhttps://example.com",
    };

    const result = coerceCopyTitleLinkFailure(validData);
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      expect(result.value).toEqual({
        error: validData.error,
        format: "text",
        occurredAt: validData.occurredAt,
        pageTitle: validData.pageTitle,
        pageUrl: validData.pageUrl,
        tabId: validData.tabId,
        text: validData.text,
      });
    }
  });

  it("parses valid data without format field", () => {
    const validData = {
      error: "Permission denied",
      occurredAt: Date.now(),
      pageTitle: "Another Page",
      pageUrl: "https://example.org",
      tabId: 456,
      text: "[Another Page](https://example.org)",
    };

    const result = coerceCopyTitleLinkFailure(validData);
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      expect(result.value).toEqual({
        error: validData.error,
        occurredAt: validData.occurredAt,
        pageTitle: validData.pageTitle,
        pageUrl: validData.pageUrl,
        tabId: validData.tabId,
        text: validData.text,
      });
      expect(result.value.format).toBeUndefined();
    }
  });

  it("parses valid data with invalid format (coerced to null, omitted)", () => {
    const validData = {
      error: "Error",
      format: "invalid-format",
      occurredAt: Date.now(),
      pageTitle: "Test",
      pageUrl: "https://test.com",
      tabId: 789,
      text: "Test\nhttps://test.com",
    };

    const result = coerceCopyTitleLinkFailure(validData);
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      expect(result.value.format).toBeUndefined();
    }
  });

  it("fails when value is not an object", () => {
    const result = coerceCopyTitleLinkFailure("not an object");
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.error).toBe("invalid");
    }
  });

  it("fails when value is null", () => {
    const result = coerceCopyTitleLinkFailure(null);
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.error).toBe("invalid");
    }
  });

  it("fails when occurredAt is missing", () => {
    const invalidData = {
      error: "Error",
      pageTitle: "Test",
      pageUrl: "https://example.com",
      tabId: 123,
      text: "Test",
    };

    const result = coerceCopyTitleLinkFailure(invalidData);
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.error).toBe("invalid");
    }
  });

  it("fails when occurredAt is not a number", () => {
    const invalidData = {
      error: "Error",
      occurredAt: "not-a-number",
      pageTitle: "Test",
      pageUrl: "https://example.com",
      tabId: 123,
      text: "Test",
    };

    const result = coerceCopyTitleLinkFailure(invalidData);
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.error).toBe("invalid");
    }
  });

  it("fails when tabId is missing", () => {
    const invalidData = {
      error: "Error",
      occurredAt: Date.now(),
      pageTitle: "Test",
      pageUrl: "https://example.com",
      text: "Test",
    };

    const result = coerceCopyTitleLinkFailure(invalidData);
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.error).toBe("invalid");
    }
  });

  it("fails when tabId is not a number", () => {
    const invalidData = {
      error: "Error",
      occurredAt: Date.now(),
      pageTitle: "Test",
      pageUrl: "https://example.com",
      tabId: "not-a-number",
      text: "Test",
    };

    const result = coerceCopyTitleLinkFailure(invalidData);
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.error).toBe("invalid");
    }
  });

  it("fails when pageTitle is missing", () => {
    const invalidData = {
      error: "Error",
      occurredAt: Date.now(),
      pageUrl: "https://example.com",
      tabId: 123,
      text: "Test",
    };

    const result = coerceCopyTitleLinkFailure(invalidData);
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.error).toBe("invalid");
    }
  });

  it("fails when pageTitle is not a string", () => {
    const invalidData = {
      error: "Error",
      occurredAt: Date.now(),
      pageTitle: 123,
      pageUrl: "https://example.com",
      tabId: 123,
      text: "Test",
    };

    const result = coerceCopyTitleLinkFailure(invalidData);
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.error).toBe("invalid");
    }
  });

  it("fails when pageUrl is missing", () => {
    const invalidData = {
      error: "Error",
      occurredAt: Date.now(),
      pageTitle: "Test",
      tabId: 123,
      text: "Test",
    };

    const result = coerceCopyTitleLinkFailure(invalidData);
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.error).toBe("invalid");
    }
  });

  it("fails when pageUrl is not a string", () => {
    const invalidData = {
      error: "Error",
      occurredAt: Date.now(),
      pageTitle: "Test",
      pageUrl: 123,
      tabId: 123,
      text: "Test",
    };

    const result = coerceCopyTitleLinkFailure(invalidData);
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.error).toBe("invalid");
    }
  });

  it("fails when text is missing", () => {
    const invalidData = {
      error: "Error",
      occurredAt: Date.now(),
      pageTitle: "Test",
      pageUrl: "https://example.com",
      tabId: 123,
    };

    const result = coerceCopyTitleLinkFailure(invalidData);
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.error).toBe("invalid");
    }
  });

  it("fails when text is not a string", () => {
    const invalidData = {
      error: "Error",
      occurredAt: Date.now(),
      pageTitle: "Test",
      pageUrl: "https://example.com",
      tabId: 123,
      text: 123,
    };

    const result = coerceCopyTitleLinkFailure(invalidData);
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.error).toBe("invalid");
    }
  });

  it("fails when error is missing", () => {
    const invalidData = {
      occurredAt: Date.now(),
      pageTitle: "Test",
      pageUrl: "https://example.com",
      tabId: 123,
      text: "Test",
    };

    const result = coerceCopyTitleLinkFailure(invalidData);
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.error).toBe("invalid");
    }
  });

  it("fails when error is not a string", () => {
    const invalidData = {
      error: 123,
      occurredAt: Date.now(),
      pageTitle: "Test",
      pageUrl: "https://example.com",
      tabId: 123,
      text: "Test",
    };

    const result = coerceCopyTitleLinkFailure(invalidData);
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.error).toBe("invalid");
    }
  });
});

describe("loadCopyTitleLinkFailure", () => {
  it("returns 'none' when data does not exist in storage", async () => {
    const storageLocalGet = vi.fn(async () => Result.succeed({}));

    const result = await loadCopyTitleLinkFailure({ storageLocalGet });
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.error).toBe("none");
    }

    expect(storageLocalGet).toHaveBeenCalledWith(["lastCopyTitleLinkFailure"]);
  });

  it("returns 'storage-error' when storage access fails", async () => {
    const storageLocalGet = vi.fn(async () =>
      Result.fail("storage operation failed")
    );

    const result = await loadCopyTitleLinkFailure({ storageLocalGet });
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.error).toBe("storage-error");
    }

    expect(storageLocalGet).toHaveBeenCalledWith(["lastCopyTitleLinkFailure"]);
  });

  it("returns 'invalid' when stored data format is invalid", async () => {
    const invalidData = {
      lastCopyTitleLinkFailure: {
        error: "Error",
        occurredAt: "not-a-number",
        pageTitle: "Test",
        pageUrl: "https://example.com",
        tabId: 123,
        text: "Test",
      },
    };
    const storageLocalGet = vi.fn(async () => Result.succeed(invalidData));

    const result = await loadCopyTitleLinkFailure({ storageLocalGet });
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.error).toBe("invalid");
    }

    expect(storageLocalGet).toHaveBeenCalledWith(["lastCopyTitleLinkFailure"]);
  });

  it("returns valid CopyTitleLinkFailure when data is correct", async () => {
    const validData: CopyTitleLinkFailure = {
      error: "Clipboard write failed",
      format: "text",
      occurredAt: Date.now(),
      pageTitle: "Test Page",
      pageUrl: "https://example.com",
      tabId: 123,
      text: "Test Page\nhttps://example.com",
    };
    const storageLocalGet = vi.fn(async () =>
      Result.succeed({ lastCopyTitleLinkFailure: validData })
    );

    const result = await loadCopyTitleLinkFailure({ storageLocalGet });
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      expect(result.value).toEqual(validData);
    }

    expect(storageLocalGet).toHaveBeenCalledWith(["lastCopyTitleLinkFailure"]);
  });
});

describe("takeCopyTitleLinkRecovery", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it.each([
    { age: 120_000, recovers: true },
    { age: 120_001, recovers: false },
  ])(
    "clears the failure and badge at age $age ms (recovers: $recovers)",
    async ({ age, recovers }) => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-12-01T00:00:00Z"));
      const failure = {
        error: "Clipboard write failed",
        occurredAt: Date.now() - age,
        pageTitle: "Example",
        pageUrl: "https://example.com/",
        tabId: 42,
        text: "Example link",
      };
      const storageLocalRemove = vi.fn(async () => Result.succeed());
      const setBadgeText = vi.fn();
      vi.stubGlobal("window", { location: { protocol: "chrome-extension:" } });
      vi.stubGlobal("chrome", { action: { setBadgeText, setTitle: vi.fn() } });

      const recovery = await takeCopyTitleLinkRecovery({
        ...createPopupRuntime(),
        getActiveTab: async () =>
          Result.succeed({ id: 42, url: failure.pageUrl }),
        storageLocalGet: async () =>
          Result.succeed({ lastCopyTitleLinkFailure: failure }),
        storageLocalRemove,
      });

      if (recovers) {
        expect(recovery?.link).toEqual({
          title: "Example",
          url: failure.pageUrl,
        });
      } else {
        expect(recovery).toBeNull();
      }
      expect(storageLocalRemove).toHaveBeenCalledWith(
        "lastCopyTitleLinkFailure"
      );
      expect(setBadgeText).toHaveBeenCalledWith({ tabId: 42, text: "" });
    }
  );

  it("removes a malformed failure so it cannot be retried on the next launch", async () => {
    vi.stubGlobal("window", { location: { protocol: "chrome-extension:" } });
    const storageLocalRemove = vi.fn(async () => Result.succeed());

    await expect(
      takeCopyTitleLinkRecovery({
        ...createPopupRuntime(),
        storageLocalGet: async () =>
          Result.succeed({ lastCopyTitleLinkFailure: "corrupt" }),
        storageLocalRemove,
      })
    ).resolves.toBeNull();
    expect(storageLocalRemove).toHaveBeenCalledWith("lastCopyTitleLinkFailure");
  });
});
