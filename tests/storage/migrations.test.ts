import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import {
  type BackupData,
  backupBeforeMigration,
  cleanOldBackups,
  getCurrentSchemaVersion,
  getMigrationLog,
  runMigrations,
  setSchemaVersion,
} from "@/storage/migrations";

const mockStorage = new Map<string, any>();
let rejectBackupWrites: (() => boolean) | undefined;
let rejectSyncReads = false;
const LEGACY_BACKUP_KEY = /^backup_\d/;
const NEW_BACKUP_KEY_V7 = /^backup_scoped_7_\d+$/;

function setupChromeMocks() {
  global.chrome = {
    runtime: {
      lastError: undefined,
    },
    storage: {
      local: {
        get: vi.fn((keys, callback) => {
          const result: Record<string, any> = {};
          if (keys === null || keys === undefined) {
            for (const [key, value] of mockStorage.entries()) {
              result[key] = value;
            }
          } else if (Array.isArray(keys)) {
            for (const key of keys) {
              if (mockStorage.has(key)) {
                result[key] = mockStorage.get(key);
              }
            }
          }
          callback(result);
        }),
        remove: vi.fn((keys, callback) => {
          for (const key of Array.isArray(keys) ? keys : [keys]) {
            mockStorage.delete(key);
          }
          if (callback) {
            callback();
          }
        }),
        set: vi.fn((items, callback) => {
          const writesBackup = Object.keys(items).some((key) =>
            key.startsWith("backup_scoped_")
          );
          if (writesBackup && rejectBackupWrites?.()) {
            global.chrome.runtime.lastError = {
              message: "QUOTA_BYTES quota exceeded",
            };
            callback?.();
            global.chrome.runtime.lastError = undefined;
            return;
          }
          for (const [key, value] of Object.entries(items)) {
            if (value !== undefined) {
              mockStorage.set(key, value);
            }
          }
          if (callback) {
            callback();
          }
        }),
      },
      sync: {
        get: vi.fn((keys, callback) => {
          if (rejectSyncReads) {
            global.chrome.runtime.lastError = {
              message: "sync read failed",
            };
            callback({});
            global.chrome.runtime.lastError = undefined;
            return;
          }
          const result: Record<string, any> = {};
          if (keys === null || keys === undefined) {
            for (const [key, value] of mockStorage.entries()) {
              if (
                !key.startsWith("backup_") &&
                key !== "schemaVersion" &&
                key !== "migrationLog"
              ) {
                result[key] = value;
              }
            }
          } else if (Array.isArray(keys)) {
            for (const key of keys) {
              if (mockStorage.has(key)) {
                result[key] = mockStorage.get(key);
              }
            }
          }
          callback(result);
        }),
        set: vi.fn((items, callback) => {
          for (const [key, value] of Object.entries(items)) {
            if (value === undefined) {
              mockStorage.delete(key);
            } else {
              mockStorage.set(key, value);
            }
          }
          if (callback) {
            callback();
          }
        }),
      },
    },
  } as any;
}

function listStoredBackups(): BackupData[] {
  return [...mockStorage.entries()]
    .filter(([key]) => key.startsWith("backup_"))
    .map(([, value]) => value as BackupData)
    .sort((a, b) => b.timestamp - a.timestamp);
}

function seedBackup(key: string): void {
  mockStorage.set(key, { localData: {}, syncData: {} });
}

function storedBackupKeys(): string[] {
  return [...mockStorage.keys()].filter((key) => key.startsWith("backup_"));
}

function hasLegacyBackup(): boolean {
  return storedBackupKeys().some((key) => LEGACY_BACKUP_KEY.test(key));
}

describe("Storage Migrations", () => {
  beforeEach(() => {
    rejectBackupWrites = undefined;
    rejectSyncReads = false;
    mockStorage.clear();
    setupChromeMocks();
    vi.clearAllMocks();
  });

  describe("getCurrentSchemaVersion / setSchemaVersion", () => {
    it("should return 0 for initial version", async () => {
      const version = await getCurrentSchemaVersion();
      expect(version).toBe(0);
    });

    it("should store and retrieve schema version", async () => {
      await setSchemaVersion(5);
      const version = await getCurrentSchemaVersion();
      expect(version).toBe(5);
    });
  });

  describe("getMigrationLog", () => {
    it("should return empty array initially", async () => {
      const log = await getMigrationLog();
      expect(log).toEqual([]);
    });
  });

  describe("backupBeforeMigration", () => {
    it("should create backup with the data migrations touch", async () => {
      mockStorage.set("aiModel", "gpt-4");
      await setSchemaVersion(3);

      await backupBeforeMigration(3);

      const backups = listStoredBackups();
      expect(backups).toHaveLength(1);
      expect(backups[0].version).toBe(3);
      expect(backups[0].localData).toEqual({ aiModel: "gpt-4" });
    });

    it("should back up search settings from sync data", async () => {
      mockStorage.set("searchEngines", [{ id: "builtin:amazon-jp" }]);

      await backupBeforeMigration(3);

      const [backup] = listStoredBackups();
      expect(backup.syncData.searchEngines).toEqual([
        { id: "builtin:amazon-jp" },
      ]);
    });

    it("should keep the local copy of sync keys moved to local when the fallback marker read fails", async () => {
      const syncMap = new Map<string, unknown>([
        ["searchEngineGroups", [{ name: "旧値" }]],
      ]);
      const localMap = new Map<string, unknown>([
        ["searchEngineGroups", [{ name: "私の比較名" }]],
        ["__storage_fallback_keys__", ["searchEngineGroups"]],
      ]);
      let markerReadFailures = 1;
      const pick = (map: Map<string, unknown>, keys: string[] | null) =>
        Object.fromEntries(
          [...map.entries()].filter(([key]) => !keys || keys.includes(key))
        );
      global.chrome = {
        runtime: { lastError: undefined },
        storage: {
          local: {
            get: vi.fn((keys, callback) => {
              const isMarkerRead =
                Array.isArray(keys) &&
                keys.length === 1 &&
                keys[0] === "__storage_fallback_keys__";
              if (isMarkerRead && markerReadFailures > 0) {
                markerReadFailures -= 1;
                global.chrome.runtime.lastError = { message: "read failed" };
                callback({});
                global.chrome.runtime.lastError = undefined;
                return;
              }
              callback(pick(localMap, keys));
            }),
            remove: vi.fn((keys, callback) => {
              for (const key of Array.isArray(keys) ? keys : [keys]) {
                localMap.delete(key);
              }
              callback?.();
            }),
            set: vi.fn((items, callback) => {
              for (const [key, value] of Object.entries(items)) {
                localMap.set(key, value);
              }
              callback?.();
            }),
          },
          sync: {
            get: vi.fn((keys, callback) => callback(pick(syncMap, keys))),
          },
        },
      } as any;

      await backupBeforeMigration(3);

      const [backup] = [...localMap.entries()]
        .filter(([key]) => key.startsWith("backup_scoped_"))
        .map(([, value]) => value as BackupData);
      expect(backup.localData.searchEngineGroups).toEqual([
        { name: "私の比較名" },
      ]);
      expect(backup.localData.__storage_fallback_keys__).toEqual([
        "searchEngineGroups",
      ]);
    });

    it("should not include credentials or earlier backups", async () => {
      const credentialKeys = [
        "openaiApiToken",
        "anthropicApiToken",
        "zaiApiToken",
        "notionApiToken",
        "chatgptCredentials",
        "chatgptClientId",
        "chatgptClientSubject",
        "chatgptHostId",
      ];
      for (const key of credentialKeys) {
        mockStorage.set(key, `secret-${key}`);
      }
      mockStorage.set("aiModel", "gpt-4");
      mockStorage.set("backup_3_1700000000000", {
        localData: { openaiApiToken: "secret-legacy" },
        syncData: {},
        timestamp: 1_700_000_000_000,
        version: 3,
      });

      await backupBeforeMigration(4);

      const backups = listStoredBackups();
      expect(backups).toHaveLength(1);
      const serialized = JSON.stringify(backups);
      expect(serialized).not.toContain("secret-");
      expect(serialized).not.toContain("backup_");
      for (const key of credentialKeys) {
        expect(backups[0].localData).not.toHaveProperty(key);
        expect(backups[0].syncData).not.toHaveProperty(key);
      }
    });
  });

  describe("backupBeforeMigration ordering", () => {
    it("should free legacy backups before writing so a full quota does not block the backup", async () => {
      seedBackup("backup_3_1700000000000");
      rejectBackupWrites = hasLegacyBackup;

      await backupBeforeMigration(4);

      expect(hasLegacyBackup()).toBe(false);
      expect(storedBackupKeys()).toHaveLength(1);
    });

    it("should keep existing backups and drop legacy ones when the write fails", async () => {
      seedBackup("backup_3_1700000000000");
      seedBackup("backup_scoped_1_1700000000001");
      seedBackup("backup_scoped_2_1700000000002");
      seedBackup("backup_scoped_3_1700000000003");
      rejectBackupWrites = () => true;

      await expect(backupBeforeMigration(4)).rejects.toThrow("Backup failed");

      expect(storedBackupKeys().sort()).toEqual([
        "backup_scoped_1_1700000000001",
        "backup_scoped_2_1700000000002",
        "backup_scoped_3_1700000000003",
      ]);
    });

    it("should drop legacy backups even when reading sync data fails", async () => {
      seedBackup("backup_3_1700000000000");
      seedBackup("backup_scoped_garbage");
      seedBackup("backup_scoped_1_1700000000001");
      rejectSyncReads = true;

      await expect(backupBeforeMigration(4)).rejects.toThrow("Backup failed");

      expect(storedBackupKeys()).toEqual(["backup_scoped_1_1700000000001"]);
    });

    it("should keep the new backup when the clock went backwards", async () => {
      seedBackup("backup_scoped_1_9000000000001");
      seedBackup("backup_scoped_2_9000000000002");
      seedBackup("backup_scoped_3_9000000000003");

      await backupBeforeMigration(7);

      const keys = storedBackupKeys().sort();
      expect(keys).toHaveLength(3);
      expect(keys).toContain("backup_scoped_2_9000000000002");
      expect(keys).toContain("backup_scoped_3_9000000000003");
      expect(keys.some((key) => NEW_BACKUP_KEY_V7.test(key))).toBe(true);
    });
  });

  describe("cleanOldBackups", () => {
    it("should remove old backups from storage", async () => {
      const baseTime = Date.now();
      for (let i = 0; i < 5; i += 1) {
        seedBackup(`backup_scoped_${i}_${baseTime + i * 1000}`);
      }

      await cleanOldBackups();

      expect(chrome.storage.local.remove).toHaveBeenCalledTimes(1);
      expect(storedBackupKeys().sort()).toEqual(
        [2, 3, 4].map((i) => `backup_scoped_${i}_${baseTime + i * 1000}`)
      );
    });

    it("should order by timestamp then version regardless of digit count", async () => {
      seedBackup("backup_scoped_9_1700000000000");
      seedBackup("backup_scoped_10_1700000000000");
      seedBackup("backup_scoped_2_999999999999");
      seedBackup("backup_scoped_11_1800000000000");
      seedBackup("backup_scoped_100_1699999999999");

      await cleanOldBackups();

      expect(storedBackupKeys().sort()).toEqual([
        "backup_scoped_10_1700000000000",
        "backup_scoped_11_1800000000000",
        "backup_scoped_9_1700000000000",
      ]);
    });

    it("should break timestamp ties by version at the retention boundary", async () => {
      seedBackup("backup_scoped_1_1700000001000");
      seedBackup("backup_scoped_2_1700000002000");
      seedBackup("backup_scoped_5_1700000000000");
      seedBackup("backup_scoped_6_1700000000000");

      await cleanOldBackups();

      expect(storedBackupKeys().sort()).toEqual([
        "backup_scoped_1_1700000001000",
        "backup_scoped_2_1700000002000",
        "backup_scoped_6_1700000000000",
      ]);
    });

    it("should remove legacy and unparseable backups even when they look newest", async () => {
      seedBackup("backup_5_1900000000000");
      seedBackup("backup_scoped_garbage");
      seedBackup(`backup_scoped_1_${"9".repeat(400)}`);
      seedBackup("backup_scoped_4_1700000000000");
      seedBackup("backup_scoped_5_1700000001000");

      await cleanOldBackups();

      expect(storedBackupKeys().sort()).toEqual([
        "backup_scoped_4_1700000000000",
        "backup_scoped_5_1700000001000",
      ]);
    });
  });

  describe("runMigrations", () => {
    it("should complete without error on empty storage", async () => {
      await expect(runMigrations()).resolves.not.toThrow();

      expect(await getCurrentSchemaVersion()).toBeGreaterThan(0);
    });

    it("should remove legacy backups even when already at the latest version", async () => {
      await runMigrations();
      mockStorage.set("backup_5_1700000000000", {
        localData: { openaiApiToken: "secret-legacy" },
        syncData: {},
        timestamp: 1_700_000_000_000,
        version: 5,
      });

      await runMigrations();

      expect(mockStorage.has("backup_5_1700000000000")).toBe(false);
    });

    it("should skip completed migrations", async () => {
      await setSchemaVersion(6);
      mockStorage.set("openaiModel", "gpt-4");

      await runMigrations();

      const version = await getCurrentSchemaVersion();
      expect(version).toBe(6);
      expect(mockStorage.has("aiModel")).toBe(false);
    });
  });

  describe("Migration v6: legacy selection", () => {
    it("removes only the old local keys without backing up their values", async () => {
      await setSchemaVersion(5);
      mockStorage.set("selectedText", "old selection");
      mockStorage.set("selectedTextOrigin", "https://example.test");
      mockStorage.set("selectedTextUpdatedAt", 123);
      mockStorage.set("selectedTextOther", "keep");

      await runMigrations();
      await runMigrations();

      expect(await getCurrentSchemaVersion()).toBe(6);
      expect(mockStorage.get("selectedTextOther")).toBe("keep");
      const [backup] = listStoredBackups();
      for (const key of [
        "selectedText",
        "selectedTextOrigin",
        "selectedTextUpdatedAt",
      ]) {
        expect(mockStorage.has(key)).toBe(false);
        expect(backup.localData).not.toHaveProperty(key);
      }
      expect(chrome.storage.local.remove).toHaveBeenCalledTimes(1);
    });

    it("keeps v5 on removal failure and retries on the next run", async () => {
      await setSchemaVersion(5);
      mockStorage.set("selectedText", "old selection");
      vi.mocked(chrome.storage.local.remove).mockImplementationOnce(() => {
        throw new Error("remove failed");
      });

      await expect(runMigrations()).rejects.toThrow("Migration v6 failed");
      expect(await getCurrentSchemaVersion()).toBe(5);
      await runMigrations();
      expect(mockStorage.has("selectedText")).toBe(false);
      expect(await getCurrentSchemaVersion()).toBe(6);
    });
  });

  describe("Migration v1: AI Settings", () => {
    it("should migrate openaiModel to aiModel", async () => {
      mockStorage.set("openaiModel", "gpt-4");

      await runMigrations();

      expect(mockStorage.get("aiModel")).toBe("gpt-4");
      const version = await getCurrentSchemaVersion();
      expect(version).toBe(6);
    });

    it("should migrate openaiCustomPrompt to aiCustomPrompt", async () => {
      mockStorage.set("openaiCustomPrompt", "Custom prompt");

      await runMigrations();

      expect(mockStorage.get("aiCustomPrompt")).toBe("Custom prompt");
      const version = await getCurrentSchemaVersion();
      expect(version).toBe(6);
    });

    it("should set aiProvider to openai when openaiApiToken exists", async () => {
      mockStorage.set("openaiApiToken", "sk-test123");

      await runMigrations();

      expect(mockStorage.get("aiProvider")).toBe("openai");
      const version = await getCurrentSchemaVersion();
      expect(version).toBe(6);
    });

    it("should not overwrite existing aiModel", async () => {
      mockStorage.set("openaiModel", "gpt-4");
      mockStorage.set("aiModel", "gpt-3.5-turbo");

      await runMigrations();

      expect(mockStorage.get("aiModel")).toBe("gpt-3.5-turbo");
    });

    it("should not overwrite existing aiProvider", async () => {
      mockStorage.set("openaiApiToken", "sk-test123");
      mockStorage.set("aiProvider", "anthropic");

      await runMigrations();

      expect(mockStorage.get("aiProvider")).toBe("anthropic");
    });

    it("should be idempotent (multiple runs produce same result)", async () => {
      mockStorage.set("openaiModel", "gpt-4");
      mockStorage.set("openaiCustomPrompt", "Custom");

      await runMigrations();
      const aiModelAfterFirst = mockStorage.get("aiModel");
      const aiCustomPromptAfterFirst = mockStorage.get("aiCustomPrompt");

      await runMigrations();
      const aiModelAfterSecond = mockStorage.get("aiModel");
      const aiCustomPromptAfterSecond = mockStorage.get("aiCustomPrompt");

      expect(aiModelAfterFirst).toBe(aiModelAfterSecond);
      expect(aiCustomPromptAfterFirst).toBe(aiCustomPromptAfterSecond);
    });

    it("should handle missing old keys gracefully", async () => {
      await expect(runMigrations()).resolves.not.toThrow();

      const version = await getCurrentSchemaVersion();
      expect(version).toBe(6);
    });
  });

  describe("Migration v2: SoundHouse search engine", () => {
    it("adds SoundHouse to existing search engines and shopping group", async () => {
      mockStorage.set("schemaVersion", 1);
      mockStorage.set("searchEngines", [
        {
          enabled: true,
          id: "builtin:amazon-jp",
          name: "Amazon",
          urlTemplate: "https://www.amazon.co.jp/s?k={query}",
        },
      ]);
      mockStorage.set("searchEngineGroups", [
        {
          enabled: true,
          engineIds: ["builtin:amazon-jp"],
          id: "group:shopping-e8c8a7d5",
          name: "お買い物",
        },
      ]);

      await runMigrations();

      expect(mockStorage.get("searchEngines")).toContainEqual({
        enabled: true,
        id: "builtin:soundhouse",
        name: "サウンドハウス",
        urlTemplate:
          "https://www.soundhouse.co.jp/search/index/?i_type=a&search_all={query}",
      });
      expect(mockStorage.get("searchEngineGroups")).toContainEqual({
        enabled: true,
        engineIds: ["builtin:amazon-jp", "builtin:soundhouse"],
        id: "group:shopping-e8c8a7d5",
        name: "お買い物",
      });
      expect(mockStorage.get("schemaVersion")).toBe(6);
    });

    it("does not duplicate SoundHouse in existing settings", async () => {
      mockStorage.set("schemaVersion", 1);
      mockStorage.set("searchEngines", [
        {
          enabled: true,
          id: "builtin:soundhouse",
          name: "サウンドハウス",
          urlTemplate:
            "https://www.soundhouse.co.jp/search/index/?i_type=a&search_all={query}",
        },
      ]);
      mockStorage.set("searchEngineGroups", [
        {
          enabled: true,
          engineIds: ["builtin:soundhouse"],
          id: "group:shopping-e8c8a7d5",
          name: "お買い物",
        },
      ]);

      await runMigrations();

      const engines = mockStorage.get("searchEngines") as Array<{
        id: string;
      }>;
      const groups = mockStorage.get("searchEngineGroups") as Array<{
        engineIds: string[];
        id: string;
      }>;
      const shoppingGroup = groups.find(
        (group) => group.id === "group:shopping-e8c8a7d5"
      );

      expect(
        engines.filter((engine) => engine.id === "builtin:soundhouse")
      ).toHaveLength(1);
      expect(
        shoppingGroup?.engineIds.filter((id) => id === "builtin:soundhouse")
      ).toHaveLength(1);
    });

    it("does not recreate a deleted shopping group", async () => {
      mockStorage.set("schemaVersion", 1);
      mockStorage.set("searchEngines", [
        {
          enabled: true,
          id: "builtin:amazon-jp",
          name: "Amazon",
          urlTemplate: "https://www.amazon.co.jp/s?k={query}",
        },
      ]);
      mockStorage.set("searchEngineGroups", []);

      await runMigrations();

      expect(mockStorage.get("searchEngineGroups")).toEqual([]);
    });
  });

  describe("Migration v3: Yandex search engine", () => {
    it("adds Yandex to existing search engines", async () => {
      mockStorage.set("schemaVersion", 2);
      mockStorage.set("searchEngines", [
        {
          enabled: true,
          id: "builtin:google",
          name: "Google",
          urlTemplate: "https://www.google.com/search?q={query}",
        },
      ]);

      await runMigrations();

      expect(mockStorage.get("searchEngines")).toContainEqual({
        enabled: true,
        id: "builtin:yandex",
        name: "Yandex",
        urlTemplate: "https://yandex.com/search/?text={query}",
      });
      expect(mockStorage.get("schemaVersion")).toBe(6);
    });

    it("does not duplicate Yandex in existing settings", async () => {
      mockStorage.set("schemaVersion", 2);
      mockStorage.set("searchEngines", [
        {
          enabled: true,
          id: "builtin:yandex",
          name: "Yandex",
          urlTemplate: "https://yandex.com/search/?text={query}",
        },
      ]);

      await runMigrations();

      const engines = mockStorage.get("searchEngines") as Array<{
        id: string;
      }>;

      expect(
        engines.filter((engine) => engine.id === "builtin:yandex")
      ).toHaveLength(1);
    });
  });

  describe("Migration v4: flea-market engines and group rework", () => {
    const defaultShoppingGroup = {
      enabled: true,
      engineIds: [
        "builtin:amazon-jp",
        "builtin:rakuten",
        "builtin:kakaku",
        "builtin:biccamera",
        "builtin:yodobashi",
        "builtin:soundhouse",
        "builtin:mercari",
      ],
      id: "group:shopping-e8c8a7d5",
      name: "お買い物",
    };

    it("appends new engines and splits the default shopping group", async () => {
      mockStorage.set("schemaVersion", 3);
      mockStorage.set("searchEngines", [
        {
          enabled: true,
          id: "builtin:mercari",
          name: "メルカリ",
          urlTemplate: "https://jp.mercari.com/search?keyword={query}",
        },
      ]);
      mockStorage.set("searchEngineGroups", [defaultShoppingGroup]);

      await runMigrations();

      const engines = mockStorage.get("searchEngines") as Array<{
        id: string;
      }>;
      const engineIds = engines.map((engine) => engine.id);
      expect(engineIds).toContain("builtin:yahoo-auctions");
      expect(engineIds).toContain("builtin:rakuma");
      expect(engineIds).toContain("builtin:paypay-fleamarket");
      expect(engineIds).toContain("builtin:github");

      const groups = mockStorage.get("searchEngineGroups") as Array<{
        engineIds: string[];
        id: string;
        name: string;
      }>;
      expect(groups.map((group) => group.name)).toEqual([
        "通販・価格比較",
        "通販・フリマ比較",
      ]);
      expect(groups[0].engineIds).not.toContain("builtin:mercari");
      expect(groups[1].engineIds).toContain("builtin:rakuma");
      expect(mockStorage.get("schemaVersion")).toBe(6);
    });

    it("leaves a customized shopping group untouched", async () => {
      mockStorage.set("schemaVersion", 3);
      mockStorage.set("searchEngines", []);
      mockStorage.set("searchEngineGroups", [
        {
          ...defaultShoppingGroup,
          engineIds: ["builtin:amazon-jp"],
        },
      ]);

      await runMigrations();

      const groups = mockStorage.get("searchEngineGroups") as Array<{
        id: string;
      }>;
      expect(groups).toHaveLength(1);
      expect(groups[0].id).toBe("group:shopping-e8c8a7d5");
    });

    it("does not split the shopping group when the group limit is reached", async () => {
      mockStorage.set("schemaVersion", 3);
      mockStorage.set("searchEngines", []);
      mockStorage.set("searchEngineGroups", [
        defaultShoppingGroup,
        ...Array.from({ length: 9 }, (_, index) => ({
          enabled: true,
          engineIds: ["builtin:amazon-jp"],
          id: `group:custom-${index}`,
          name: `カスタム${index}`,
        })),
      ]);

      await runMigrations();

      const groups = mockStorage.get("searchEngineGroups") as Array<{
        id: string;
      }>;
      expect(groups).toHaveLength(10);
      expect(groups[0].id).toBe("group:shopping-e8c8a7d5");
    });
  });

  describe("Migration v5: default search group renames", () => {
    it("renames untouched legacy default groups to clearer names", async () => {
      mockStorage.set("schemaVersion", 4);
      mockStorage.set("searchEngineGroups", [
        {
          enabled: true,
          engineIds: ["builtin:amazon-jp", "builtin:rakuten"],
          id: "group:daily-needs-5e2b8f14",
          name: "日用品系",
        },
        {
          enabled: false,
          engineIds: ["builtin:kakaku", "builtin:mercari"],
          id: "group:deep-comparison-9a4c6d27",
          name: "徹底比較",
        },
        {
          enabled: true,
          engineIds: ["builtin:x-twitter", "builtin:youtube"],
          id: "group:trend-9f3b2d1a",
          name: "トレンド",
        },
      ]);

      await runMigrations();

      const groups = mockStorage.get("searchEngineGroups") as Array<{
        enabled: boolean;
        engineIds: string[];
        id: string;
        name: string;
      }>;
      expect(groups.map((group) => group.name)).toEqual([
        "通販・価格比較",
        "通販・フリマ比較",
        "SNS・動画",
      ]);
      expect(groups[1].enabled).toBe(false);
      expect(groups[0].engineIds).toEqual([
        "builtin:amazon-jp",
        "builtin:rakuten",
      ]);
      expect(mockStorage.get("schemaVersion")).toBe(6);
    });

    it("preserves user-renamed groups and avoids duplicate group names", async () => {
      mockStorage.set("schemaVersion", 4);
      mockStorage.set("searchEngineGroups", [
        {
          enabled: true,
          engineIds: ["builtin:amazon-jp"],
          id: "group:daily-needs-5e2b8f14",
          name: "マイ通販",
        },
        {
          enabled: true,
          engineIds: ["builtin:kakaku"],
          id: "group:deep-comparison-9a4c6d27",
          name: "徹底比較",
        },
        {
          enabled: true,
          engineIds: ["builtin:google"],
          id: "group:custom-conflict",
          name: "通販・フリマ比較",
        },
      ]);

      await runMigrations();

      const groups = mockStorage.get("searchEngineGroups") as Array<{
        id: string;
        name: string;
      }>;
      expect(groups.map((group) => group.name)).toEqual([
        "マイ通販",
        "徹底比較",
        "通販・フリマ比較",
      ]);
      expect(mockStorage.get("schemaVersion")).toBe(6);
    });
  });
});
