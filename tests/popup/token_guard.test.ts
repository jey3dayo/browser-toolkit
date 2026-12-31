import { Result } from "@praha/byethrow";
import { describe, expect, it, vi } from "vite-plus/test";
import { t } from "@/i18n";
import {
  ensureNotionTokenConfigured,
  ensureOpenAiTokenConfigured,
} from "@/popup/token_guard";
import { createChromeStub } from "../helpers/chromeStub";

describe("ensureOpenAiTokenConfigured", () => {
  it("returns Success when token exists", async () => {
    const storageLocalGet = vi.fn(async () =>
      Result.succeed({ openaiApiToken: "sk-test" })
    );
    const showNotification = vi.fn();
    const navigate = vi.fn();

    const result = await ensureOpenAiTokenConfigured({
      navigate,
      showNotification,
      storageLocalGet,
    });
    expect(Result.isSuccess(result)).toBe(true);

    expect(showNotification).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
  });

  it("returns Success when the selected provider token exists", async () => {
    const storageLocalGet = vi.fn(async () =>
      Result.succeed({
        aiProvider: "anthropic",
        anthropicApiToken: "sk-anthropic",
        openaiApiToken: "",
      })
    );
    const showNotification = vi.fn();
    const navigate = vi.fn();

    const result = await ensureOpenAiTokenConfigured({
      navigate,
      showNotification,
      storageLocalGet,
    });
    expect(Result.isSuccess(result)).toBe(true);

    expect(showNotification).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
  });

  it("returns Success for chatgpt when credentials are stored", async () => {
    const storageLocalGet = vi.fn(async () =>
      Result.succeed({
        aiProvider: "chatgpt",
        chatgptCredentials: {
          accessToken: "a",
          clientId: "c",
          email: null,
          expiresAtMs: 1,
          idToken: "i",
          refreshToken: "r",
          scope: "s",
          subject: "u",
        },
      })
    );
    const showNotification = vi.fn();

    const result = await ensureOpenAiTokenConfigured({
      navigate: vi.fn(),
      showNotification,
      storageLocalGet,
    });

    expect(Result.isSuccess(result)).toBe(true);
    expect(showNotification).not.toHaveBeenCalled();
  });

  it("reports a missing token for chatgpt without credentials even with an api key", async () => {
    const storageLocalGet = vi.fn(async () =>
      Result.succeed({ aiProvider: "chatgpt", openaiApiToken: "sk-test" })
    );
    const showNotification = vi.fn();

    const result = await ensureOpenAiTokenConfigured({
      navigate: vi.fn(),
      showNotification,
      storageLocalGet,
    });

    expect(Result.isFailure(result) && result.error).toBe("missing-token");
    expect(showNotification).toHaveBeenCalledTimes(1);
  });

  it("navigates to the settings pane with token focus when the token is missing", async () => {
    const storageLocalGet = vi.fn(async () =>
      Result.succeed({ openaiApiToken: "" })
    );
    const showNotification = vi.fn();
    const navigate = vi.fn();

    const result = await ensureOpenAiTokenConfigured({
      navigate,
      showNotification,
      storageLocalGet,
    });
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.error).toBe("missing-token");
    }

    expect(showNotification).toHaveBeenCalledWith(
      {
        action: {
          label: "→ 設定を開く",
          onClick: expect.any(Function),
        },
        message: "API トークンまたは ChatGPT プランが未設定です",
      },
      "error"
    );

    expect(navigate).not.toHaveBeenCalled();

    const [[callArgs]] = showNotification.mock.calls;
    if (typeof callArgs !== "string" && callArgs.action) {
      callArgs.action.onClick();
    }
    expect(navigate).toHaveBeenCalledWith("pane-settings", {
      focus: "token",
    });
  });

  it("offers a settings action instead of navigating when storage fails", async () => {
    const storageLocalGet = vi.fn(async () => Result.fail("storage failed"));
    const showNotification = vi.fn();
    const navigate = vi.fn();

    const result = await ensureOpenAiTokenConfigured({
      navigate,
      showNotification,
      storageLocalGet,
    });
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.error).toBe("storage-error");
    }

    expect(showNotification).toHaveBeenCalledWith(
      {
        action: {
          label: "→ 設定を開く",
          onClick: expect.any(Function),
        },
        message: expect.any(String),
      },
      "error"
    );
    expect(navigate).not.toHaveBeenCalled();

    const [[callArgs]] = showNotification.mock.calls;
    if (typeof callArgs !== "string" && callArgs.action) {
      callArgs.action.onClick();
    }
    expect(navigate).toHaveBeenCalledWith("pane-settings", {
      focus: "token",
    });
  });

  it("offers a settings action instead of navigating when storage throws", async () => {
    const storageLocalGet = vi.fn(() => {
      throw new Error("storage threw");
    });
    const showNotification = vi.fn();
    const navigate = vi.fn();

    const result = await ensureOpenAiTokenConfigured({
      navigate,
      showNotification,
      storageLocalGet,
    });
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.error).toBe("storage-error");
    }

    expect(navigate).not.toHaveBeenCalled();

    const [[callArgs]] = showNotification.mock.calls;
    if (typeof callArgs !== "string" && callArgs.action) {
      callArgs.action.onClick();
    }
    expect(navigate).toHaveBeenCalledWith("pane-settings", {
      focus: "token",
    });
  });
});

describe("ensureNotionTokenConfigured", () => {
  it("uses the local Notion token independently of the AI provider", async () => {
    const storageLocalGet = vi.fn(async () =>
      Result.succeed({ notionApiToken: " test " })
    );
    const showNotification = vi.fn();
    expect(
      await ensureNotionTokenConfigured({
        navigate: vi.fn(),
        showNotification,
        storageLocalGet,
      })
    ).toEqual(Result.succeed("test"));
    expect(storageLocalGet).toHaveBeenCalledWith(["notionApiToken"]);
    expect(showNotification).not.toHaveBeenCalled();
  });

  it("offers the Notion settings action when the token is missing", async () => {
    const navigate = vi.fn();
    const showNotification = vi.fn();
    const result = await ensureNotionTokenConfigured({
      navigate,
      showNotification,
      storageLocalGet: async () => Result.succeed({ notionApiToken: " " }),
    });
    expect(result).toEqual(Result.fail("missing-token"));
    const [[notification]] = showNotification.mock.calls;
    expect(notification).toMatchObject({ action: { label: "設定を開く" } });
    notification.action.onClick();
    expect(navigate).toHaveBeenCalledWith("pane-notion", {
      focus: "notion-token",
      surface: "options",
    });
  });

  it("reports a storage error for a failed read", async () => {
    const showNotification = vi.fn();
    const result = await ensureNotionTokenConfigured({
      navigate: vi.fn(),
      showNotification,
      storageLocalGet: async () => Result.fail("private error detail"),
    });
    expect(result).toEqual(Result.fail("storage-error"));
    expect(showNotification).toHaveBeenCalledWith(
      "Notion の設定を読み込めませんでした。",
      "error"
    );
  });

  it("reports a read exception as a storage error", async () => {
    const showNotification = vi.fn();
    const result = await ensureNotionTokenConfigured({
      navigate: vi.fn(),
      showNotification,
      storageLocalGet: () => {
        throw new Error("private read failure");
      },
    });

    expect(result).toEqual(Result.fail("storage-error"));
    expect(showNotification).toHaveBeenCalledExactlyOnceWith(
      t("notionPane.errors.storage"),
      "error"
    );
  });

  it("reports a non-string stored token as a storage error", async () => {
    const { storageLocalGet } = await import("@/storage/helpers");
    const chrome = createChromeStub();
    chrome.storage.local.get.mockImplementation(
      (_keys: unknown, callback?: (data: Record<string, unknown>) => void) =>
        callback?.({ notionApiToken: 42 })
    );
    vi.stubGlobal("chrome", chrome);
    try {
      const showNotification = vi.fn();
      const result = await ensureNotionTokenConfigured({
        navigate: vi.fn(),
        showNotification,
        storageLocalGet,
      });

      expect(result).toEqual(Result.fail("storage-error"));
      expect(showNotification).toHaveBeenCalledExactlyOnceWith(
        t("notionPane.errors.storage"),
        "error"
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
