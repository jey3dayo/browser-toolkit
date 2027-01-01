import { t } from "@/i18n";
import {
  FALLBACK_KEYS_MARKER,
  readFallbackKeys,
} from "@/storage/sync_fallback";
import type { LocalStorageData } from "@/storage/types";
import { runSequentially } from "@/utils/async";

/**
 * Chrome Storage Sync のクォータ制限
 * @see https://developer.chrome.com/docs/extensions/reference/api/storage#property-sync-QUOTA_BYTES_PER_ITEM
 */
export const QUOTA_BYTES_PER_ITEM = 8192;

type QuotaCheckResult =
  { ok: true } | { ok: false; sizeBytes: number; key: string };

export function checkStorageQuota(
  items: Record<string, unknown>
): QuotaCheckResult {
  for (const [key, value] of Object.entries(items)) {
    const jsonStr = JSON.stringify(value);
    const sizeBytes = new Blob([jsonStr]).size;

    if (sizeBytes > QUOTA_BYTES_PER_ITEM) {
      return { key, ok: false, sizeBytes };
    }
  }
  return { ok: true };
}

function createStorageWrapper<TArgs extends unknown[], TResult>(
  operation: (
    resolve: (value: TResult) => void,
    reject: (reason: Error) => void,
    ...args: TArgs
  ) => void
): (...args: TArgs) => Promise<TResult> {
  return (...args: TArgs) =>
    new Promise((resolve, reject) => {
      operation(resolve, reject, ...args);
    });
}

export const STORAGE_RESERVED_KEYS = {
  BACKUP_PREFIX: "backup_",
  FALLBACK_KEYS_MARKER,
  MIGRATION_LOG: "migrationLog",
  SCHEMA_VERSION: "schemaVersion",
} as const;

const FALLBACK_MARKER_LOCK = "storage-fallback-marker";

// popup と service worker が同じマーカーを読んで書くため、拡張 origin 共通のロックで直列化する
export function withFallbackMarkerLock<T>(task: () => Promise<T>): Promise<T> {
  return navigator.locks.request(FALLBACK_MARKER_LOCK, task);
}

function clearFallbackStateForKeys(keys: string[]): Promise<void> {
  return withFallbackMarkerLock(async () => {
    const markerKey = STORAGE_RESERVED_KEYS.FALLBACK_KEYS_MARKER;
    const fallbackKeys = [...(await readFallbackKeys())];
    const keysToClear = fallbackKeys.filter((key) => keys.includes(key));
    if (keysToClear.length === 0) {
      return;
    }

    await storageLocalRemove(keysToClear);
    const remaining = fallbackKeys.filter((key) => !keys.includes(key));
    await (remaining.length === 0
      ? storageLocalRemove(markerKey)
      : storageLocalSet({ [markerKey]: remaining }));
  });
}

function persistFallbackItems(items: Record<string, unknown>): Promise<void> {
  return withFallbackMarkerLock(async () => {
    const fallbackKeys = await readFallbackKeys();
    await storageLocalSet({
      ...items,
      [STORAGE_RESERVED_KEYS.FALLBACK_KEYS_MARKER]: [
        ...new Set([...fallbackKeys, ...Object.keys(items)]),
      ],
    });
  });
}

export const storageSyncGet = createStorageWrapper<[string[] | null], unknown>(
  (resolve, reject, keys) => {
    chrome.storage.sync.get(keys, (syncItems) => {
      const err = chrome.runtime.lastError;
      if (err) {
        reject(new Error(err.message));
        return;
      }

      const markerKey = STORAGE_RESERVED_KEYS.FALLBACK_KEYS_MARKER;
      chrome.storage.local.get([markerKey], (markerData) => {
        const markerErr = chrome.runtime.lastError;
        if (markerErr) {
          console.error(
            "[storageSyncGet] Failed to load fallback marker:",
            markerErr
          );
          resolve(syncItems);
          return;
        }

        const fallbackKeys =
          (markerData[markerKey] as string[] | undefined) ?? [];
        const fallbackKeySet = new Set(fallbackKeys);
        const keysInLocal =
          keys === null
            ? fallbackKeys
            : keys.filter((key) => fallbackKeySet.has(key));

        if (keysInLocal.length === 0) {
          resolve(syncItems);
          return;
        }

        chrome.storage.local.get(keysInLocal, (localItems) => {
          const localErr = chrome.runtime.lastError;
          if (localErr) {
            reject(new Error(localErr.message));
            return;
          }

          resolve({ ...syncItems, ...localItems });
        });
      });
    });
  }
);

export const storageSyncSet = createStorageWrapper<
  [Record<string, unknown>],
  void
>((resolve, reject, items) => {
  const quotaCheck = checkStorageQuota(items);
  if (!quotaCheck.ok) {
    console.warn(
      `Storage quota exceeded for key '${quotaCheck.key}' (${quotaCheck.sizeBytes} bytes). Falling back to local storage.`
    );

    chrome.notifications
      .create({
        iconUrl: chrome.runtime.getURL("images/icon48.png"),
        message: t("background.storage.quotaMessage", {
          key: quotaCheck.key,
          sizeKB: Math.round(quotaCheck.sizeBytes / 1024),
        }),
        priority: 2,
        title: t("background.storage.quotaTitle"),
        type: "basic",
      })
      .catch((err) => {
        console.error("Failed to create notification:", err);
      });

    persistFallbackItems(items).then(resolve, reject);
    return;
  }

  chrome.storage.sync.set(items, () => {
    const err = chrome.runtime.lastError;
    if (err) {
      if (err.message?.includes("QUOTA")) {
        console.warn(
          `Storage quota error: ${err.message}. Falling back to local storage.`
        );

        chrome.notifications
          .create({
            iconUrl: chrome.runtime.getURL("images/icon48.png"),
            message: t("background.storage.quotaFallbackMessage"),
            priority: 2,
            title: t("background.storage.quotaTitle"),
            type: "basic",
          })
          .catch((notifErr) => {
            console.error("Failed to create notification:", notifErr);
          });

        persistFallbackItems(items).then(resolve, reject);
        return;
      }

      reject(new Error(err.message));
      return;
    }
    clearFallbackStateForKeys(Object.keys(items)).then(resolve, reject);
  });
});

// 退避済みのキーは local の写しが優先されるため、写しとマーカーも更新する
export async function storageSyncSetEffective(
  items: Record<string, unknown>
): Promise<void> {
  const fallbackKeys = await readFallbackKeys();
  const entries = Object.entries(items);
  const plain = entries.filter(([key]) => !fallbackKeys.has(key));
  if (plain.length > 0) {
    await storageSyncSetRaw(Object.fromEntries(plain));
  }
  await runSequentially(
    entries.filter(([key]) => fallbackKeys.has(key)),
    ([key, value]) => storageSyncSet({ [key]: value })
  );
}

export const storageSyncGetRaw = createStorageWrapper<[string[]], unknown>(
  (resolve, reject, keys) => {
    chrome.storage.sync.get(keys, (items) => {
      const err = chrome.runtime.lastError;
      if (err) {
        reject(new Error(err.message));
        return;
      }
      resolve(items);
    });
  }
);

export const storageSyncSetRaw = createStorageWrapper<
  [Record<string, unknown>],
  void
>((resolve, reject, items) => {
  chrome.storage.sync.set(items, () => {
    const err = chrome.runtime.lastError;
    if (err) {
      reject(new Error(err.message));
      return;
    }
    resolve();
  });
});

export const storageSyncRemoveRaw = createStorageWrapper<[string[]], void>(
  (resolve, reject, keys) => {
    chrome.storage.sync.remove(keys, () => {
      const err = chrome.runtime.lastError;
      if (err) {
        reject(new Error(err.message));
        return;
      }
      resolve();
    });
  }
);

export const storageSyncRemove = createStorageWrapper<[string[]], void>(
  (resolve, reject, keys) => {
    storageSyncRemoveRaw(keys)
      .then(() => clearFallbackStateForKeys(keys))
      .then(resolve, reject);
  }
);

export const storageLocalGet = createStorageWrapper<[string[] | null], unknown>(
  (resolve, reject, keys) => {
    chrome.storage.local.get(keys, (items) => {
      const err = chrome.runtime.lastError;
      if (err) {
        reject(new Error(err.message));
        return;
      }
      resolve(items);
    });
  }
);

export const storageLocalSet = createStorageWrapper<
  [Record<string, unknown>],
  void
>((resolve, reject, items) => {
  chrome.storage.local.set(items, () => {
    const err = chrome.runtime.lastError;
    if (err) {
      reject(new Error(err.message));
      return;
    }
    resolve();
  });
});

export const storageLocalRemove = createStorageWrapper<
  [string[] | string],
  void
>((resolve, reject, keys) => {
  chrome.storage.local.remove(keys, () => {
    const err = chrome.runtime.lastError;
    if (err) {
      reject(new Error(err.message));
      return;
    }
    resolve();
  });
});

export function storageLocalGetTyped(
  keys: (keyof LocalStorageData)[]
): Promise<Partial<LocalStorageData>> {
  return storageLocalGet(keys as string[]) as Promise<
    Partial<LocalStorageData>
  >;
}
