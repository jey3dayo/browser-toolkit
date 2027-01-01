import { Result } from "@praha/byethrow";
import { describe, expect, it } from "vite-plus/test";
import {
  SETTINGS_TRANSFER_LOCAL_KEYS,
  SETTINGS_TRANSFER_MAX_BYTES,
  SETTINGS_TRANSFER_SYNC_KEYS,
} from "@/schemas/settings_transfer";
import { SEARCH_ENGINE_GROUP_IDS } from "@/search_engine_groups";
import { MAX_SEARCH_ENGINES } from "@/search_engines";
import { LATEST_SCHEMA_VERSION } from "@/storage/migrations";
import { parseSettingsTransfer } from "@/storage/settings_transfer";
import {
  TRANSFER_LOCAL,
  TRANSFER_SYNC,
  transferFile,
} from "../helpers/settingsFixtures";

async function parseOrThrow(text: string) {
  const parsed = await parseSettingsTransfer(text);
  if (Result.isFailure(parsed)) {
    throw new Error(parsed.error);
  }
  return parsed.value;
}

async function errorOf(text: string) {
  const parsed = await parseSettingsTransfer(text);
  return Result.isFailure(parsed) ? parsed.error : undefined;
}

describe("parseSettingsTransfer", () => {
  it("許可リストの全キーを受理する", async () => {
    const file = await parseOrThrow(transferFile());

    expect(Object.keys(file.local).sort()).toEqual(
      [...SETTINGS_TRANSFER_LOCAL_KEYS].sort()
    );
    expect(Object.keys(file.sync).sort()).toEqual(
      [...SETTINGS_TRANSFER_SYNC_KEYS].sort()
    );
    expect(file.local).toEqual(TRANSFER_LOCAL);
    expect(file.sync).toEqual(TRANSFER_SYNC);
  });

  it("v0 のファイルは移行してから受理する", async () => {
    const file = await parseOrThrow(
      transferFile({
        local: {
          openaiApiToken: "dummy-openai-token",
          openaiCustomPrompt: "legacy prompt",
          openaiModel: "legacy-model",
        },
        schemaVersion: 0,
        sync: {
          searchEngines: TRANSFER_SYNC.searchEngines,
        },
      })
    );

    expect(file.schemaVersion).toBe(LATEST_SCHEMA_VERSION);
    expect(file.local).toEqual({
      aiCustomPrompt: "legacy prompt",
      aiModel: "legacy-model",
      aiProvider: "openai",
      openaiApiToken: "dummy-openai-token",
    });
    expect(file.sync.searchEngines?.length).toBeGreaterThan(1);
  });

  it("v4 のファイルは v5・v6 の移行を適用する", async () => {
    const file = await parseOrThrow(
      transferFile({
        local: {},
        schemaVersion: 4,
        sync: {
          searchEngineGroups: [
            {
              enabled: true,
              engineIds: ["builtin:google"],
              id: SEARCH_ENGINE_GROUP_IDS.SNS_AND_VIDEO,
              name: "トレンド",
            },
          ],
        },
      })
    );

    expect(file.schemaVersion).toBe(LATEST_SCHEMA_VERSION);
    expect(file.sync.searchEngines).toBeUndefined();
    expect(file.sync.searchEngineGroups?.map(({ name }) => name)).toEqual([
      "SNS・動画",
    ]);
  });

  it("現行版の旧 OpenAI キーは新しいキーへ正規化する", async () => {
    const file = await parseOrThrow(
      transferFile({
        local: { openaiCustomPrompt: "legacy", openaiModel: "legacy-model" },
        sync: {},
      })
    );

    expect(file.local).toEqual({
      aiCustomPrompt: "legacy",
      aiModel: "legacy-model",
    });
  });

  it.each([
    ["JSON でない", "not json", "read"],
    ["上限を超える", " ".repeat(SETTINGS_TRANSFER_MAX_BYTES + 1), "tooLarge"],
    ["schemaVersion がない", JSON.stringify({ local: {} }), "invalid"],
    [
      "新しい版",
      transferFile({ schemaVersion: LATEST_SCHEMA_VERSION + 1 }),
      "newer",
    ],
    ["空の現行版", transferFile({ local: {}, sync: {} }), "invalid"],
    [
      "空の v0",
      transferFile({ local: {}, schemaVersion: 0, sync: {} }),
      "invalid",
    ],
    [
      "未知のキー",
      transferFile({ local: { unknownKey: 1 }, sync: {} }),
      "invalid",
    ],
    [
      "内部の予約キー",
      transferFile({ local: { schemaVersion: 6 }, sync: {} }),
      "invalid",
    ],
    [
      "再サインインが必要な認証情報",
      transferFile({ local: { chatgptCredentials: {} }, sync: {} }),
      "invalid",
    ],
    [
      "型の誤り",
      transferFile({ local: { theme: "sepia" }, sync: {} }),
      "invalid",
    ],
    [
      "存在しないエンジンを参照するグループ",
      transferFile({
        local: {},
        sync: { searchEngineGroups: TRANSFER_SYNC.searchEngineGroups },
      }),
      "invalid",
    ],
    [
      "存在しない Notion フォーム",
      transferFile({
        local: { notionLastFormId: TRANSFER_LOCAL.notionLastFormId },
        sync: {},
      }),
      "invalid",
    ],
    [
      "重複した ID",
      transferFile({
        local: {},
        sync: {
          textTemplates: [
            ...TRANSFER_SYNC.textTemplates,
            ...TRANSFER_SYNC.textTemplates,
          ],
        },
      }),
      "invalid",
    ],
    [
      "スクリプト URL",
      transferFile({
        local: {},
        sync: {
          searchEngines: [
            {
              enabled: true,
              id: "custom:x",
              name: "x",
              urlTemplate: "javascript:alert('{query}')",
            },
          ],
        },
      }),
      "invalid",
    ],
    [
      "旧版で移行できない内容",
      transferFile({
        local: {},
        schemaVersion: 2,
        sync: {
          searchEngines: Array.from({ length: MAX_SEARCH_ENGINES }, (_, i) => ({
            ...TRANSFER_SYNC.searchEngines[0],
            id: `custom:${i}`,
          })),
        },
      }),
      "migration",
    ],
  ])("%s ファイルは拒否する", async (_name, text, expected) => {
    expect(await errorOf(text)).toBe(expected);
  });
});
