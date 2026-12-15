import { Result } from "@praha/byethrow";
import { describe, expect, it } from "vitest";
import { loadAiSettings, migrateToAiSettings } from "@/ai/settings";
import {
  ANTHROPIC_MODELS,
  DEFAULT_OPENAI_MODEL,
  OPENAI_MODELS,
} from "@/constants/models";
import type { LocalStorageData } from "@/storage/types";

describe("ai/settings", () => {
  describe("loadAiSettings", () => {
    it("accepts chatgpt when valid credentials are stored and carries no token", () => {
      const result = loadAiSettings({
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
        openaiApiToken: "sk-must-not-be-used",
      });

      expect(Result.isSuccess(result) && result.value.provider).toBe("chatgpt");
      expect(Result.isSuccess(result) && "token" in result.value).toBe(false);
    });

    it("rejects chatgpt without credentials even when an api key exists", () => {
      const result = loadAiSettings({
        aiProvider: "chatgpt",
        openaiApiToken: "sk-test-token",
      });

      expect(Result.isFailure(result)).toBe(true);
      expect(result).not.toHaveProperty("errorKind");
    });

    it("rejects chatgpt when stored credentials are malformed", () => {
      const result = loadAiSettings({
        aiProvider: "chatgpt",
        chatgptCredentials: JSON.parse('{"accessToken":"a"}'),
      });

      expect(Result.isFailure(result)).toBe(true);
    });

    it("uses Luna for new or reset model settings", () => {
      const result = loadAiSettings({ openaiApiToken: "sk-test-token" });
      expect(Result.isSuccess(result) && result.value.model).toBe(
        DEFAULT_OPENAI_MODEL
      );
    });

    it.each(Object.values(OPENAI_MODELS))(
      "preserves a saved supported model %s in either storage key",
      (model) => {
        for (const key of ["aiModel", "openaiModel"]) {
          const result = loadAiSettings({
            [key]: model,
            openaiApiToken: "sk-test-token",
          });
          expect(Result.isSuccess(result) && result.value.model).toBe(model);
        }
      }
    );
    it("uses the default for unsupported settings without changing the saved value", () => {
      const storage = {
        aiModel: "unsupported-model",
        openaiApiToken: "sk-test-token",
      };
      const result = loadAiSettings(storage);
      expect(Result.isSuccess(result) && result.value.model).toBe(
        DEFAULT_OPENAI_MODEL
      );
      expect(storage.aiModel).toBe("unsupported-model");
    });

    it("loads settings from new keys", () => {
      const storage: LocalStorageData = {
        aiCustomPrompt: "test prompt",
        aiModel: ANTHROPIC_MODELS.CLAUDE_SONNET_5,
        aiProvider: "anthropic",
        anthropicApiToken: "sk-test-token",
      };

      const result = loadAiSettings(storage);
      expect(Result.isSuccess(result)).toBe(true);

      if (Result.isSuccess(result)) {
        expect(result.value.provider).toBe("anthropic");
        expect(result.value.token).toBe("sk-test-token");
        expect(result.value.model).toBe(ANTHROPIC_MODELS.CLAUDE_SONNET_5);
        expect(result.value.customPrompt).toBe("test prompt");
        expect(result.value.baseUrl).toBe("https://api.anthropic.com/v1");
      }
    });

    it("falls back to old keys when new keys are missing", () => {
      const storage: LocalStorageData = {
        openaiApiToken: "sk-old-token",
        openaiCustomPrompt: "old prompt",
        openaiModel: "unsupported-model",
      };

      const result = loadAiSettings(storage);
      expect(Result.isSuccess(result)).toBe(true);

      if (Result.isSuccess(result)) {
        expect(result.value.provider).toBe("openai");
        expect(result.value.token).toBe("sk-old-token");
        expect(result.value.model).toBe(DEFAULT_OPENAI_MODEL);
        expect(result.value.customPrompt).toBe("old prompt");
        expect(result.value.baseUrl).toBe("https://api.openai.com/v1");
      }
    });

    it("uses provider-specific token key", () => {
      const storage: LocalStorageData = {
        aiProvider: "openai",
        anthropicApiToken: "sk-anthropic-token",
        openaiApiToken: "sk-openai-token",
      };

      const result = loadAiSettings(storage);
      expect(Result.isSuccess(result)).toBe(true);

      if (Result.isSuccess(result)) {
        expect(result.value.token).toBe("sk-openai-token");
      }
    });

    it("fails when no token is provided", () => {
      const storage: LocalStorageData = {};

      const result = loadAiSettings(storage);
      expect(Result.isFailure(result)).toBe(true);

      if (Result.isFailure(result)) {
        expect(result.error).toBe("APIトークンが設定されていません");
        expect(result.errorKind).toBe("token-missing");
      }
    });

    it("trims token before returning settings", () => {
      const storage: LocalStorageData = {
        aiProvider: "openai",
        openaiApiToken: "  sk-test-token\n",
      };

      const result = loadAiSettings(storage);
      expect(Result.isSuccess(result)).toBe(true);

      if (Result.isSuccess(result)) {
        expect(result.value.token).toBe("sk-test-token");
      }
    });

    it("fails when token is whitespace only", () => {
      const storage: LocalStorageData = {
        aiProvider: "openai",
        openaiApiToken: "   \n\t",
      };

      const result = loadAiSettings(storage);
      expect(Result.isFailure(result)).toBe(true);

      if (Result.isFailure(result)) {
        expect(result.error).toBe("APIトークンが設定されていません");
      }
    });

    it("normalizes invalid provider to openai", () => {
      const storage: LocalStorageData = {
        aiProvider: "invalid-provider",
        openaiApiToken: "sk-test-token",
      };

      const result = loadAiSettings(storage);
      expect(Result.isSuccess(result)).toBe(true);

      if (Result.isSuccess(result)) {
        expect(result.value.provider).toBe("openai");
      }
    });

    it("normalizes invalid model to provider default", () => {
      const storage: LocalStorageData = {
        aiModel: "invalid-model",
        aiProvider: "anthropic",
        anthropicApiToken: "sk-test-token",
      };

      const result = loadAiSettings(storage);
      expect(Result.isSuccess(result)).toBe(true);

      if (Result.isSuccess(result)) {
        expect(result.value.model).toBe(ANTHROPIC_MODELS.CLAUDE_SONNET_5);
      }
    });
  });

  describe("migrateToAiSettings", () => {
    it("migrates old keys to new keys", async () => {
      const mockStorage = {
        get: async (_keys: string[]) => ({
          openaiApiToken: "sk-old-token",
          openaiCustomPrompt: "old prompt",
          openaiModel: "unsupported-model",
        }),
        set: (items: Record<string, unknown>) => {
          expect(items.aiProvider).toBe("openai");
          expect(items.aiModel).toBe("unsupported-model");
          expect(items.aiCustomPrompt).toBe("old prompt");
          return Promise.resolve();
        },
      } as chrome.storage.LocalStorageArea;

      await migrateToAiSettings(mockStorage);
    });

    it("does not migrate if new keys already exist", async () => {
      let setCalled = false;
      const mockStorage = {
        get: async (_keys: string[]) => ({
          aiProvider: "anthropic",
          anthropicApiToken: "sk-new-token",
          openaiApiToken: "sk-old-token",
        }),
        set: (_items: Record<string, unknown>) => {
          setCalled = true;
          return Promise.resolve();
        },
      } as chrome.storage.LocalStorageArea;

      await migrateToAiSettings(mockStorage);
      expect(setCalled).toBe(false);
    });

    it("does not migrate if no old keys exist", async () => {
      let setCalled = false;
      const mockStorage = {
        get: async (_keys: string[]) => ({}),
        set: (_items: Record<string, unknown>) => {
          setCalled = true;
          return Promise.resolve();
        },
      } as chrome.storage.LocalStorageArea;

      await migrateToAiSettings(mockStorage);
      expect(setCalled).toBe(false);
    });
  });
});
