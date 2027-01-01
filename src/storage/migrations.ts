import {
  STORAGE_RESERVED_KEYS,
  storageLocalGet,
  storageLocalRemove,
  storageLocalSet,
  storageSyncGet,
  storageSyncSet,
} from "@/background/storage";
import {
  DEFAULT_SEARCH_ENGINE_GROUPS,
  MAX_SEARCH_ENGINE_GROUPS,
  normalizeSearchEngineGroups,
  SEARCH_ENGINE_GROUP_IDS,
  type SearchEngineGroup,
} from "@/search_engine_groups";
import type { SearchEngine } from "@/search_engine_types";
import {
  BUILTIN_SEARCH_ENGINE_IDS,
  DEFAULT_SEARCH_ENGINES,
  MAX_SEARCH_ENGINES,
  normalizeSearchEngines,
  YANDEX_SEARCH_ENGINE,
} from "@/search_engines";
import type { LocalStorageData, SyncStorageData } from "@/storage/types";
import { runSequentially } from "@/utils/async";

export interface MigrationStore {
  local: {
    get: (keys: string[]) => Promise<unknown>;
    remove: (keys: string[]) => Promise<void>;
    set: (items: Record<string, unknown>) => Promise<void>;
  };
  sync: {
    get: (keys: string[]) => Promise<unknown>;
    set: (items: Record<string, unknown>) => Promise<void>;
  };
}

interface Migration {
  description: string;
  localKeys: readonly string[];
  migrate: (store: MigrationStore) => Promise<void>;
  syncKeys: readonly string[];
  version: number;
}

const deviceStore: MigrationStore = {
  local: {
    get: storageLocalGet,
    remove: storageLocalRemove,
    set: storageLocalSet,
  },
  sync: { get: storageSyncGet, set: storageSyncSet },
};

const AI_SETTINGS_LOCAL_KEYS: (keyof LocalStorageData)[] = [
  "aiProvider",
  "aiModel",
  "aiCustomPrompt",
  "openaiApiToken",
  "openaiModel",
  "openaiCustomPrompt",
];

const SEARCH_ENGINES_SYNC_KEYS: (keyof SyncStorageData)[] = ["searchEngines"];

const SEARCH_ENGINE_GROUPS_SYNC_KEYS: (keyof SyncStorageData)[] = [
  "searchEngineGroups",
];

const SEARCH_SETTINGS_SYNC_KEYS: (keyof SyncStorageData)[] = [
  ...SEARCH_ENGINES_SYNC_KEYS,
  ...SEARCH_ENGINE_GROUPS_SYNC_KEYS,
];

const LEGACY_SELECTION_KEYS = [
  "selectedText",
  "selectedTextOrigin",
  "selectedTextUpdatedAt",
];

const CREDENTIAL_LOCAL_KEYS: ReadonlySet<string> = new Set<
  keyof LocalStorageData
>([
  "openaiApiToken",
  "anthropicApiToken",
  "zaiApiToken",
  "notionApiToken",
  "chatgptCredentials",
  "chatgptClientId",
  "chatgptClientSubject",
  "chatgptHostId",
]);

const SOUNDHOUSE_SEARCH_ENGINE_V2: SearchEngine = {
  enabled: true,
  id: BUILTIN_SEARCH_ENGINE_IDS.SOUNDHOUSE,
  name: "サウンドハウス",
  urlTemplate:
    "https://www.soundhouse.co.jp/search/index/?i_type=a&search_all={query}",
};

function appendSoundHouseSearchEngine(
  searchEngines: SearchEngine[]
): SearchEngine[] {
  if (
    searchEngines.some(
      (engine) => engine.id === BUILTIN_SEARCH_ENGINE_IDS.SOUNDHOUSE
    )
  ) {
    return searchEngines;
  }
  return [...searchEngines, { ...SOUNDHOUSE_SEARCH_ENGINE_V2 }];
}

function appendYandexSearchEngine(
  searchEngines: SearchEngine[]
): SearchEngine[] {
  if (
    searchEngines.some(
      (engine) => engine.id === BUILTIN_SEARCH_ENGINE_IDS.YANDEX
    )
  ) {
    return searchEngines;
  }
  return [...searchEngines, { ...YANDEX_SEARCH_ENGINE }];
}

function appendSoundHouseToShoppingGroup(
  searchEngineGroups: SearchEngineGroup[]
): SearchEngineGroup[] {
  return searchEngineGroups.map((group) => {
    if (
      group.id !== SEARCH_ENGINE_GROUP_IDS.SHOPPING ||
      group.engineIds.includes(BUILTIN_SEARCH_ENGINE_IDS.SOUNDHOUSE)
    ) {
      return group;
    }
    return {
      ...group,
      engineIds: [...group.engineIds, BUILTIN_SEARCH_ENGINE_IDS.SOUNDHOUSE],
    };
  });
}

const SEARCH_ENGINE_IDS_ADDED_IN_V4: string[] = [
  BUILTIN_SEARCH_ENGINE_IDS.GITHUB,
  BUILTIN_SEARCH_ENGINE_IDS.GOOGLE_MAPS,
  BUILTIN_SEARCH_ENGINE_IDS.KAKAKU,
  BUILTIN_SEARCH_ENGINE_IDS.YAHOO_AUCTIONS,
  BUILTIN_SEARCH_ENGINE_IDS.RAKUMA,
  BUILTIN_SEARCH_ENGINE_IDS.PAYPAY_FLEAMARKET,
];

const SEARCH_ENGINES_ADDED_IN_V4: SearchEngine[] =
  DEFAULT_SEARCH_ENGINES.filter((engine) =>
    SEARCH_ENGINE_IDS_ADDED_IN_V4.includes(engine.id)
  );

function appendSearchEnginesAddedInV4(
  searchEngines: SearchEngine[]
): SearchEngine[] {
  const existingIds = new Set(searchEngines.map((engine) => engine.id));
  const missing = SEARCH_ENGINES_ADDED_IN_V4.filter(
    (engine) => !existingIds.has(engine.id)
  );
  const capacity = MAX_SEARCH_ENGINES - searchEngines.length;
  if (missing.length === 0 || capacity <= 0) {
    return searchEngines;
  }
  return [...searchEngines, ...missing.slice(0, capacity)];
}

const DEFAULT_SHOPPING_GROUP_ENGINE_IDS: string[] = [
  BUILTIN_SEARCH_ENGINE_IDS.AMAZON_JP,
  BUILTIN_SEARCH_ENGINE_IDS.RAKUTEN,
  BUILTIN_SEARCH_ENGINE_IDS.KAKAKU,
  BUILTIN_SEARCH_ENGINE_IDS.BICCAMERA,
  BUILTIN_SEARCH_ENGINE_IDS.YODOBASHI,
  BUILTIN_SEARCH_ENGINE_IDS.SOUNDHOUSE,
  BUILTIN_SEARCH_ENGINE_IDS.MERCARI,
];

function reworkDefaultShoppingGroup(
  searchEngineGroups: SearchEngineGroup[]
): SearchEngineGroup[] {
  const index = searchEngineGroups.findIndex(
    (group) => group.id === SEARCH_ENGINE_GROUP_IDS.SHOPPING
  );
  const shoppingGroup = searchEngineGroups[index];
  if (!shoppingGroup) {
    return searchEngineGroups;
  }

  const isDefaultMembership =
    shoppingGroup.engineIds.length ===
      DEFAULT_SHOPPING_GROUP_ENGINE_IDS.length &&
    DEFAULT_SHOPPING_GROUP_ENGINE_IDS.every((id) =>
      shoppingGroup.engineIds.includes(id)
    );
  // Splitting one group into two must not push the total past the limit,
  // otherwise normalization would silently drop the last group.
  if (
    !isDefaultMembership ||
    searchEngineGroups.length >= MAX_SEARCH_ENGINE_GROUPS
  ) {
    return searchEngineGroups;
  }

  const replacements = DEFAULT_SEARCH_ENGINE_GROUPS.filter(
    (group) =>
      group.id === SEARCH_ENGINE_GROUP_IDS.RETAIL_COMPARE ||
      group.id === SEARCH_ENGINE_GROUP_IDS.RETAIL_AND_FLEA_COMPARE
  ).map((group) => ({ ...group, enabled: shoppingGroup.enabled }));

  return [
    ...searchEngineGroups.slice(0, index),
    ...replacements,
    ...searchEngineGroups.slice(index + 1),
  ];
}

const LEGACY_DEFAULT_GROUP_RENAMES: ReadonlyMap<
  string,
  { from: string; to: string }
> = new Map([
  [
    SEARCH_ENGINE_GROUP_IDS.RETAIL_COMPARE,
    { from: "日用品系", to: "通販・価格比較" },
  ],
  [
    SEARCH_ENGINE_GROUP_IDS.RETAIL_AND_FLEA_COMPARE,
    { from: "徹底比較", to: "通販・フリマ比較" },
  ],
  [
    SEARCH_ENGINE_GROUP_IDS.SNS_AND_VIDEO,
    { from: "トレンド", to: "SNS・動画" },
  ],
]);

function renameDefaultSearchEngineGroups(
  searchEngineGroups: SearchEngineGroup[]
): SearchEngineGroup[] {
  const usedNames = new Set(searchEngineGroups.map((group) => group.name));
  let changed = false;

  const next = searchEngineGroups.map((group) => {
    const rename = LEGACY_DEFAULT_GROUP_RENAMES.get(group.id);
    if (!rename || group.name !== rename.from || usedNames.has(rename.to)) {
      return group;
    }
    usedNames.delete(group.name);
    usedNames.add(rename.to);
    changed = true;
    return { ...group, name: rename.to };
  });

  return changed ? next : searchEngineGroups;
}

const migrations: Migration[] = [
  {
    description: "Migrate legacy OpenAI settings to unified AI settings",
    localKeys: AI_SETTINGS_LOCAL_KEYS,
    migrate: async ({ local }) => {
      const data = (await local.get(AI_SETTINGS_LOCAL_KEYS)) as Record<
        string,
        unknown
      >;

      const updates: Partial<LocalStorageData> = {};

      if (typeof data.openaiModel === "string" && !data.aiModel) {
        updates.aiModel = data.openaiModel;
      }

      if (typeof data.openaiCustomPrompt === "string" && !data.aiCustomPrompt) {
        updates.aiCustomPrompt = data.openaiCustomPrompt;
      }

      if (typeof data.openaiApiToken === "string" && !data.aiProvider) {
        updates.aiProvider = "openai";
      }

      if (Object.keys(updates).length > 0) {
        await local.set(updates);
        console.log("[migration v1] AI settings migrated");
      }
    },
    syncKeys: [],
    version: 1,
  },
  {
    description: "Add SoundHouse to default search settings",
    localKeys: [],
    migrate: async ({ sync }) => {
      const data = (await sync.get(SEARCH_SETTINGS_SYNC_KEYS)) as Record<
        string,
        unknown
      >;

      const updates: {
        searchEngineGroups?: SearchEngineGroup[];
        searchEngines?: SearchEngine[];
      } = {};

      if (Array.isArray(data.searchEngines)) {
        const searchEngines = normalizeSearchEngines(data.searchEngines);
        const nextSearchEngines = appendSoundHouseSearchEngine(searchEngines);
        if (nextSearchEngines.length !== searchEngines.length) {
          updates.searchEngines = nextSearchEngines;
        }
      }

      if (Array.isArray(data.searchEngineGroups)) {
        const searchEngineGroups = normalizeSearchEngineGroups(
          data.searchEngineGroups
        );
        const shoppingGroup = searchEngineGroups.find(
          (group) => group.id === SEARCH_ENGINE_GROUP_IDS.SHOPPING
        );
        if (
          shoppingGroup &&
          !shoppingGroup.engineIds.includes(
            BUILTIN_SEARCH_ENGINE_IDS.SOUNDHOUSE
          )
        ) {
          updates.searchEngineGroups =
            appendSoundHouseToShoppingGroup(searchEngineGroups);
        }
      }

      if (Object.keys(updates).length > 0) {
        await sync.set(updates);
        console.log("[migration v2] SoundHouse search settings migrated");
      }
    },
    syncKeys: SEARCH_SETTINGS_SYNC_KEYS,
    version: 2,
  },
  {
    description: "Add Yandex to default search settings",
    localKeys: [],
    migrate: async ({ sync }) => {
      const data = (await sync.get(SEARCH_ENGINES_SYNC_KEYS)) as Record<
        string,
        unknown
      >;

      if (Array.isArray(data.searchEngines)) {
        const searchEngines = normalizeSearchEngines(data.searchEngines);
        const nextSearchEngines = appendYandexSearchEngine(searchEngines);
        if (nextSearchEngines.length !== searchEngines.length) {
          await sync.set({ searchEngines: nextSearchEngines });
          console.log("[migration v3] Yandex search settings migrated");
        }
      }
    },
    syncKeys: SEARCH_ENGINES_SYNC_KEYS,
    version: 3,
  },
  {
    description:
      "Add flea-market search engines and split the default shopping group",
    localKeys: [],
    migrate: async ({ sync }) => {
      const data = (await sync.get(SEARCH_SETTINGS_SYNC_KEYS)) as Record<
        string,
        unknown
      >;

      const updates: {
        searchEngineGroups?: SearchEngineGroup[];
        searchEngines?: SearchEngine[];
      } = {};

      if (Array.isArray(data.searchEngines)) {
        const searchEngines = normalizeSearchEngines(data.searchEngines);
        const nextSearchEngines = appendSearchEnginesAddedInV4(searchEngines);
        if (nextSearchEngines.length !== searchEngines.length) {
          updates.searchEngines = nextSearchEngines;
        }
      }

      if (Array.isArray(data.searchEngineGroups)) {
        const searchEngineGroups = normalizeSearchEngineGroups(
          data.searchEngineGroups
        );
        const nextSearchEngineGroups =
          reworkDefaultShoppingGroup(searchEngineGroups);
        if (nextSearchEngineGroups !== searchEngineGroups) {
          updates.searchEngineGroups = nextSearchEngineGroups;
        }
      }

      if (Object.keys(updates).length > 0) {
        await sync.set(updates);
        console.log("[migration v4] Search settings migrated");
      }
    },
    syncKeys: SEARCH_SETTINGS_SYNC_KEYS,
    version: 4,
  },
  {
    description: "Rename default search engine groups to clearer names",
    localKeys: [],
    migrate: async ({ sync }) => {
      const data = (await sync.get(SEARCH_ENGINE_GROUPS_SYNC_KEYS)) as Record<
        string,
        unknown
      >;

      if (Array.isArray(data.searchEngineGroups)) {
        const searchEngineGroups = normalizeSearchEngineGroups(
          data.searchEngineGroups
        );
        const nextSearchEngineGroups =
          renameDefaultSearchEngineGroups(searchEngineGroups);
        if (nextSearchEngineGroups !== searchEngineGroups) {
          await sync.set({ searchEngineGroups: nextSearchEngineGroups });
          console.log("[migration v5] Default search group names migrated");
        }
      }
    },
    syncKeys: SEARCH_ENGINE_GROUPS_SYNC_KEYS,
    version: 5,
  },
  {
    description: "Remove the retired local selection cache",
    localKeys: LEGACY_SELECTION_KEYS,
    migrate: ({ local }) => local.remove(LEGACY_SELECTION_KEYS),
    syncKeys: [],
    version: 6,
  },
];

export const LATEST_SCHEMA_VERSION = migrations.at(-1)?.version ?? 0;

export type SettingsDataAreas = {
  local: Record<string, unknown>;
  sync: Record<string, unknown>;
};

function createMemoryArea(
  data: Record<string, unknown>
): MigrationStore["local"] {
  return {
    get: (keys) =>
      Promise.resolve(
        structuredClone(
          Object.fromEntries(
            keys
              .filter((key) => Object.hasOwn(data, key))
              .map((key) => [key, data[key]])
          )
        )
      ),
    remove: (keys) => {
      for (const key of keys) {
        Reflect.deleteProperty(data, key);
      }
      return Promise.resolve();
    },
    set: (items) => {
      Object.assign(data, structuredClone(items));
      return Promise.resolve();
    },
  };
}

export async function migrateSettingsData(
  data: SettingsDataAreas,
  fromVersion: number
): Promise<SettingsDataAreas> {
  const migrated = structuredClone(data);
  const store: MigrationStore = {
    local: createMemoryArea(migrated.local),
    sync: createMemoryArea(migrated.sync),
  };
  await runSequentially(
    migrations.filter((migration) => migration.version > fromVersion),
    (migration) => migration.migrate(store)
  );
  return migrated;
}

interface MigrationLogEntry {
  description: string;
  error?: string;
  success: boolean;
  timestamp: number;
  version: number;
}

export interface BackupData {
  localData: Record<string, unknown>;
  syncData: Record<string, unknown>;
  timestamp: number;
  version: number;
}

const SCHEMA_VERSION_KEY = STORAGE_RESERVED_KEYS.SCHEMA_VERSION;
const MIGRATION_LOG_KEY = STORAGE_RESERVED_KEYS.MIGRATION_LOG;
const BACKUP_KEY_PREFIX = `${STORAGE_RESERVED_KEYS.BACKUP_PREFIX}scoped_`;
const BACKUP_KEY_PATTERN = new RegExp(`^${BACKUP_KEY_PREFIX}(\\d+)_(\\d+)$`);
const MAX_BACKUPS = 3;

function collectBackupKeys(
  select: (migration: Migration) => readonly string[]
): string[] {
  return [...new Set(migrations.flatMap(select))].filter(
    (key) =>
      !(CREDENTIAL_LOCAL_KEYS.has(key) || LEGACY_SELECTION_KEYS.includes(key))
  );
}

const BACKUP_SYNC_KEYS = collectBackupKeys((migration) => migration.syncKeys);
const BACKUP_LOCAL_KEYS = [
  ...new Set([
    ...collectBackupKeys((migration) => migration.localKeys),
    ...BACKUP_SYNC_KEYS,
    STORAGE_RESERVED_KEYS.FALLBACK_KEYS_MARKER,
  ]),
];

interface ParsedBackupKey {
  key: string;
  timestamp: number;
  version: number;
}

function parseBackupKey(key: string): ParsedBackupKey | undefined {
  const match = BACKUP_KEY_PATTERN.exec(key);
  const version = Number(match?.[1]);
  const timestamp = Number(match?.[2]);
  if (!(Number.isSafeInteger(version) && Number.isSafeInteger(timestamp))) {
    return undefined;
  }
  return { key, timestamp, version };
}

function compareNewestFirst(a: ParsedBackupKey, b: ParsedBackupKey): number {
  return b.timestamp - a.timestamp || b.version - a.version;
}

export async function getCurrentSchemaVersion(): Promise<number> {
  const data = (await storageLocalGet([SCHEMA_VERSION_KEY])) as Record<
    string,
    unknown
  >;
  return (data[SCHEMA_VERSION_KEY] as number | undefined) ?? 0;
}

export async function setSchemaVersion(version: number): Promise<void> {
  await storageLocalSet({ [SCHEMA_VERSION_KEY]: version });
}

async function logMigration(entry: MigrationLogEntry): Promise<void> {
  const data = (await storageLocalGet([MIGRATION_LOG_KEY])) as Record<
    string,
    unknown
  >;
  const log =
    (data[MIGRATION_LOG_KEY] as MigrationLogEntry[] | undefined) ?? [];
  log.push(entry);
  await storageLocalSet({ [MIGRATION_LOG_KEY]: log });
}

export async function getMigrationLog(): Promise<MigrationLogEntry[]> {
  const data = (await storageLocalGet([MIGRATION_LOG_KEY])) as Record<
    string,
    unknown
  >;
  return (data[MIGRATION_LOG_KEY] as MigrationLogEntry[] | undefined) ?? [];
}

export async function backupBeforeMigration(version: number): Promise<void> {
  try {
    await removeUnusableBackups();

    const syncData = await storageSyncGet(BACKUP_SYNC_KEYS);
    const localData = await storageLocalGet(BACKUP_LOCAL_KEYS);

    const backup: BackupData = {
      localData: localData as Record<string, unknown>,
      syncData: syncData as Record<string, unknown>,
      timestamp: Date.now(),
      version,
    };

    const backupKey = `${BACKUP_KEY_PREFIX}${version}_${backup.timestamp}`;
    await storageLocalSet({ [backupKey]: backup });

    await cleanOldBackups(backupKey);
  } catch (error) {
    console.error("[migrations] Backup failed:", error);
    throw new Error(
      `Backup failed: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error }
    );
  }
}

async function listBackupKeys(): Promise<string[]> {
  const allData = await storageLocalGet(null);
  return Object.keys(allData as Record<string, unknown>).filter((key) =>
    key.startsWith(STORAGE_RESERVED_KEYS.BACKUP_PREFIX)
  );
}

async function removeUnusableBackups(): Promise<void> {
  const unusableKeys = (await listBackupKeys()).filter(
    (key) => parseBackupKey(key) === undefined
  );
  if (unusableKeys.length > 0) {
    await storageLocalRemove(unusableKeys);
  }
}

export async function cleanOldBackups(keepKey?: string): Promise<void> {
  const storedKeys = await listBackupKeys();
  const newestFirst = storedKeys
    .map(parseBackupKey)
    .filter((parsed) => parsed !== undefined)
    .filter((parsed) => parsed.key !== keepKey)
    .sort(compareNewestFirst)
    .map((parsed) => parsed.key);
  const keysToKeep = new Set(
    keepKey === undefined
      ? newestFirst.slice(0, MAX_BACKUPS)
      : [keepKey, ...newestFirst.slice(0, MAX_BACKUPS - 1)]
  );

  const keysToRemove = storedKeys.filter((key) => !keysToKeep.has(key));
  if (keysToRemove.length > 0) {
    await storageLocalRemove(keysToRemove);
  }
}

let activeMigrations: Promise<void> = Promise.resolve();

export function waitForMigrations(): Promise<void> {
  return activeMigrations;
}

export function runMigrations(): Promise<void> {
  const run = performMigrations();
  activeMigrations = run.catch(() => undefined);
  return run;
}

async function performMigrations(): Promise<void> {
  if (migrations.length === 0) {
    console.log("[migrations] No migrations defined");
    return;
  }

  const currentVersion = await getCurrentSchemaVersion();
  const targetVersion = LATEST_SCHEMA_VERSION;

  if (currentVersion >= targetVersion) {
    console.log(`[migrations] Already at latest version: ${currentVersion}`);
    await cleanOldBackups();
    return;
  }

  console.log(
    `[migrations] Running migrations from v${currentVersion} to v${targetVersion}`
  );

  await backupBeforeMigration(currentVersion);

  const runMigration = async (migration: Migration): Promise<void> => {
    console.log(
      `[migrations] Running migration v${migration.version}: ${migration.description}`
    );

    const entry: MigrationLogEntry = {
      description: migration.description,
      success: false,
      timestamp: Date.now(),
      version: migration.version,
    };

    try {
      await migration.migrate(deviceStore);
      await setSchemaVersion(migration.version);
      entry.success = true;
      console.log(`[migrations] Migration v${migration.version} completed`);
    } catch (error) {
      entry.error = error instanceof Error ? error.message : String(error);
      console.error(
        `[migrations] Migration v${migration.version} failed:`,
        error
      );
      await logMigration(entry);
      throw new Error(
        `Migration v${migration.version} failed: ${entry.error}`,
        {
          cause: error,
        }
      );
    }

    await logMigration(entry);
  };

  await runSequentially(
    migrations.filter((migration) => migration.version > currentVersion),
    runMigration
  );

  console.log(
    `[migrations] All migrations completed. Current version: ${targetVersion}`
  );
}
