import { Result } from "@praha/byethrow";
import { scheduleRefreshContextMenus } from "@/background/context_menu_registry";
import { syncFocusOverrideContentScript } from "@/background/focus_override_registration";
import { queueFormOperation } from "@/background/runtime_notion_handlers";
import {
  parseStoredSearchBlocklistRevision,
  queueSearchBlocklistOperation,
} from "@/background/runtime_search_blocklist_handlers";
import { normalizeSettingsForExport } from "@/background/settings_export_normalize";
import {
  STORAGE_RESERVED_KEYS,
  storageLocalGet,
  storageLocalRemove,
  storageLocalSet,
  storageSyncGetRaw,
  storageSyncRemove,
  storageSyncRemoveRaw,
  storageSyncSet,
  storageSyncSetRaw,
  withFallbackMarkerLock,
} from "@/background/storage";
import {
  SETTINGS_TRANSFER_LEGACY_LOCAL_KEYS,
  SETTINGS_TRANSFER_LEGACY_SYNC_KEYS,
  SETTINGS_TRANSFER_LOCAL_KEYS,
  SETTINGS_TRANSFER_SYNC_KEYS,
  type SettingsExportError,
  type SettingsImportError,
  type SettingsTransferFile,
} from "@/schemas/settings_transfer";
import {
  LATEST_SCHEMA_VERSION,
  migrateSettingsData,
  type SettingsDataAreas,
  waitForMigrations,
} from "@/storage/migrations";
import { parseSettingsTransfer } from "@/storage/settings_transfer";
import { runSequentially } from "@/utils/async";
import { isRecord } from "@/utils/guards";
import { ignoreRejection } from "@/utils/ignore_rejection";

const MARKER_KEY = STORAGE_RESERVED_KEYS.FALLBACK_KEYS_MARKER;
const RULES_KEY = "searchBlocklistRules";
const REVISION_KEY = "searchBlocklistRevision";
const SYNC_KEYS = [
  ...SETTINGS_TRANSFER_SYNC_KEYS,
  ...SETTINGS_TRANSFER_LEGACY_SYNC_KEYS,
];
const LOCAL_KEYS = [
  ...SETTINGS_TRANSFER_LOCAL_KEYS,
  ...SETTINGS_TRANSFER_LEGACY_LOCAL_KEYS,
];
const SYNC_KEY_SET: ReadonlySet<string> = new Set(SYNC_KEYS);
// フォールバックした sync 設定の写しとマーカーも local に置かれる
const LOCAL_SNAPSHOT_KEYS = [...LOCAL_KEYS, ...SYNC_KEYS, MARKER_KEY];

function toRecord(value: unknown): Record<string, unknown> {
  return isRecord(value) ? value : {};
}

function pick(
  source: Record<string, unknown>,
  keys: readonly string[]
): Record<string, unknown> {
  return Object.fromEntries(
    keys
      .filter((key) => Object.hasOwn(source, key))
      .map((key) => [key, source[key]])
  );
}

function missingFrom(
  source: Record<string, unknown>,
  keys: readonly string[]
): string[] {
  return keys.filter((key) => !Object.hasOwn(source, key));
}

async function readStoredSettings(): Promise<{
  areas: SettingsDataAreas;
  schemaVersion: number;
}> {
  // マーカーが読めないと古い sync の値を書き出すため、storageSyncGet は使わない
  const marker = toRecord(await storageLocalGet([MARKER_KEY]))[MARKER_KEY];
  const fallbackKeys = Array.isArray(marker)
    ? SYNC_KEYS.filter((key) => marker.includes(key))
    : [];
  const syncItems = toRecord(await storageSyncGetRaw(SYNC_KEYS));
  const localItems = toRecord(
    await storageLocalGet([
      ...LOCAL_KEYS,
      ...fallbackKeys,
      STORAGE_RESERVED_KEYS.SCHEMA_VERSION,
    ])
  );
  const version = localItems[STORAGE_RESERVED_KEYS.SCHEMA_VERSION];
  return {
    areas: {
      local: pick(localItems, LOCAL_KEYS),
      sync: { ...syncItems, ...pick(localItems, fallbackKeys) },
    },
    schemaVersion: typeof version === "number" ? version : 0,
  };
}

async function buildExportContent(stored: {
  areas: SettingsDataAreas;
  schemaVersion: number;
}): Promise<string> {
  const areas =
    stored.schemaVersion < LATEST_SCHEMA_VERSION
      ? await migrateSettingsData(stored.areas, stored.schemaVersion)
      : stored.areas;
  const { local, sync } = normalizeSettingsForExport(areas);
  return JSON.stringify(
    {
      exportedAt: new Date().toISOString(),
      local,
      schemaVersion: LATEST_SCHEMA_VERSION,
      sync,
    },
    null,
    2
  );
}

export async function exportSettings(): Promise<
  Result.Result<{ content: string }, SettingsExportError>
> {
  let stored: Awaited<ReturnType<typeof readStoredSettings>>;
  try {
    await waitForMigrations();
    stored = await readStoredSettings();
  } catch {
    return Result.fail("exportFailed");
  }

  // ここから先は読み出した値だけを扱うため、失敗は保存データ側に原因がある
  try {
    const content = await buildExportContent(stored);
    // 取り込めないファイルを書き出さない
    const verified = await parseSettingsTransfer(content);
    if (Result.isSuccess(verified)) {
      return Result.succeed({ content });
    }
    return Result.fail(
      verified.error === "tooLarge" ? "exportFailed" : "invalidData"
    );
  } catch {
    return Result.fail("invalidData");
  }
}

type Snapshot = SettingsDataAreas & { revision: number };

async function takeSnapshot(): Promise<Snapshot> {
  const sync = toRecord(await storageSyncGetRaw(SYNC_KEYS));
  const stored = toRecord(
    await storageLocalGet([...LOCAL_SNAPSHOT_KEYS, REVISION_KEY])
  );
  return {
    local: pick(stored, LOCAL_SNAPSHOT_KEYS),
    revision: parseStoredSearchBlocklistRevision(stored[REVISION_KEY]),
    sync,
  };
}

// 別タブで開いたままの編集画面が、取り込んだ保存先を古い revision で上書きしないようにする
function advanceFormRevisions(
  forms: SettingsTransferFile["local"]["notionForms"],
  stored: unknown
): SettingsTransferFile["local"]["notionForms"] {
  const revisions = new Map<unknown, number>(
    (Array.isArray(stored) ? stored : [])
      .filter(isRecord)
      .flatMap(({ id, revision }) =>
        typeof revision === "number" && Number.isSafeInteger(revision)
          ? [[id, revision]]
          : []
      )
  );
  return forms?.map((form) => {
    const existing = revisions.get(form.id);
    return existing === undefined
      ? form
      : { ...form, revision: Math.max(form.revision, existing + 1) };
  });
}

async function replaceSettings(
  file: SettingsTransferFile,
  snapshot: Snapshot
): Promise<void> {
  // ensure*Initialized が欠落キーへ既定値を書くため、削除は書き込みの後に行う
  // storageSyncSet は 1 キーでも超過すると全キーを local へ逃がすため、1 件ずつ書く
  await runSequentially(Object.entries(file.sync), ([key, value]) =>
    storageSyncSet({ [key]: value })
  );
  const notionForms = advanceFormRevisions(
    file.local.notionForms,
    snapshot.local.notionForms
  );
  await storageLocalSet({
    ...file.local,
    ...(notionForms ? { notionForms } : {}),
    [REVISION_KEY]: snapshot.revision + 1,
    [RULES_KEY]: file.local.searchBlocklistRules ?? [],
  });
  await storageSyncRemove(missingFrom(file.sync, SYNC_KEYS));
  await storageLocalRemove(
    missingFrom(file.local, LOCAL_KEYS).filter((key) => key !== RULES_KEY)
  );
}

function isSameValue(left: unknown, right: unknown): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function changedItems(
  before: Record<string, unknown>,
  current: Record<string, unknown>
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(before).filter(
      ([key, value]) => !isSameValue(value, current[key])
    )
  );
}

async function restoreSync(before: Record<string, unknown>): Promise<void> {
  const current = toRecord(await storageSyncGetRaw(SYNC_KEYS));
  const added = SYNC_KEYS.filter(
    (key) => Object.hasOwn(current, key) && !Object.hasOwn(before, key)
  );
  if (added.length > 0) {
    await storageSyncRemoveRaw(added);
  }
  const changed = changedItems(before, current);
  if (Object.keys(changed).length > 0) {
    await storageSyncSetRaw(changed);
  }
}

function toKeyList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((key): key is string => typeof key === "string")
    : [];
}

// 取り込み対象外のキーを別の画面が退避していても、そのマーカーは残す
function mergeFallbackMarker(
  before: Record<string, unknown>,
  current: Record<string, unknown>
): Record<string, unknown> {
  const { [MARKER_KEY]: marker, ...rest } = before;
  const keys = [
    ...toKeyList(current[MARKER_KEY]).filter((key) => !SYNC_KEY_SET.has(key)),
    ...toKeyList(marker).filter((key) => SYNC_KEY_SET.has(key)),
  ];
  return keys.length > 0 ? { ...rest, [MARKER_KEY]: keys } : rest;
}

function restoreLocal({ local, revision }: Snapshot): Promise<void> {
  return withFallbackMarkerLock(async () => {
    const current = toRecord(
      await storageLocalGet([...LOCAL_SNAPSHOT_KEYS, REVISION_KEY])
    );
    const target = mergeFallbackMarker(local, current);
    const added = LOCAL_SNAPSHOT_KEYS.filter(
      (key) => Object.hasOwn(current, key) && !Object.hasOwn(target, key)
    );
    if (added.length > 0) {
      await storageLocalRemove(added);
    }
    const changed = changedItems(target, current);
    const currentRevision = parseStoredSearchBlocklistRevision(
      current[REVISION_KEY]
    );
    // ルールを戻すときも revision は巻き戻さない
    if (currentRevision !== revision) {
      changed[REVISION_KEY] = currentRevision + 1;
    }
    if (Object.keys(changed).length > 0) {
      await storageLocalSet(changed);
    }
  });
}

async function restoreSnapshot(snapshot: Snapshot): Promise<boolean> {
  const results = await Promise.allSettled([
    restoreSync(snapshot.sync),
    restoreLocal(snapshot),
  ]);
  return results.every(({ status }) => status === "fulfilled");
}

// sync の onChanged は local へのフォールバックを検知しないため、明示的に反映する
function reapplySettings(): void {
  ignoreRejection(
    scheduleRefreshContextMenus(),
    "settings_transfer: refresh context menus"
  );
  ignoreRejection(
    syncFocusOverrideContentScript(),
    "settings_transfer: sync focus override"
  );
}

async function applySettings(
  file: SettingsTransferFile
): Promise<Result.Result<Record<string, never>, SettingsImportError>> {
  let snapshot: Snapshot;
  try {
    snapshot = await takeSnapshot();
  } catch {
    return Result.fail("rolledBack");
  }

  try {
    await replaceSettings(file, snapshot);
    return Result.succeed({});
  } catch {
    // 実行中のメニュー更新が既定値を書き終えてから復元する
    await scheduleRefreshContextMenus().catch(() => undefined);
    return Result.fail(
      (await restoreSnapshot(snapshot)) ? "rolledBack" : "restoreFailed"
    );
  } finally {
    reapplySettings();
  }
}

export async function importSettings(
  content: string
): Promise<Result.Result<Record<string, never>, SettingsImportError>> {
  const parsed = await parseSettingsTransfer(content);
  if (Result.isFailure(parsed)) {
    return parsed;
  }
  await waitForMigrations();
  return queueSearchBlocklistOperation(() =>
    queueFormOperation(() => applySettings(parsed.value))
  );
}
