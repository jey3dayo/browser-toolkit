import { Result } from "@praha/byethrow";
import {
  storageLocalGet,
  storageLocalSet,
  storageSyncSetEffective,
} from "@/background/storage";
import { t } from "@/i18n";
import type { PopupRuntime } from "@/popup/runtime";
import { hasChromeApi, wrapChromeApi } from "@/popup/runtime_chrome";
import { storageSyncGetEffective } from "@/storage/sync_fallback";
import type { LocalStorageData, SyncStorageData } from "@/storage/types";

const FALLBACK_STORAGE_PREFIX = "mbu:popup:";
type StorageAreaName = "sync" | "local";
type StorageHandlerParams = {
  area: StorageAreaName;
  isExtensionPage: boolean;
  errorMessage: string;
};

function fallbackStorageGet(
  scope: StorageAreaName,
  keys: string[]
): Record<string, unknown> {
  const data: Record<string, unknown> = {};
  for (const key of keys) {
    let raw: string | null = null;
    try {
      raw = window.localStorage.getItem(
        `${FALLBACK_STORAGE_PREFIX}${scope}:${key}`
      );
    } catch {
      raw = null;
    }
    if (raw === null) {
      continue;
    }
    try {
      data[key] = JSON.parse(raw) as unknown;
    } catch {}
  }
  return data;
}

function fallbackStorageSet(
  scope: StorageAreaName,
  items: Record<string, unknown>
): void {
  for (const [key, value] of Object.entries(items)) {
    try {
      window.localStorage.setItem(
        `${FALLBACK_STORAGE_PREFIX}${scope}:${key}`,
        JSON.stringify(value)
      );
    } catch {}
  }
}

function fallbackStorageRemove(
  scope: StorageAreaName,
  keys: string[] | string
): void {
  const list = Array.isArray(keys) ? keys : [keys];
  for (const key of list) {
    try {
      window.localStorage.removeItem(
        `${FALLBACK_STORAGE_PREFIX}${scope}:${key}`
      );
    } catch {}
  }
}
function includesPrivateNotionStorage(
  area: StorageAreaName,
  keys: string[]
): boolean {
  return (
    area === "local" &&
    keys.some((key) => key === "notionApiToken" || key === "notionForms")
  );
}

function getStorageArea(area: StorageAreaName): chrome.storage.StorageArea {
  return chrome.storage[area];
}

function createStorageGetter<TData>(
  params: StorageHandlerParams
): (keys: string[]) => Promise<Result.Result<Partial<TData>, string>> {
  return async (keys) => {
    if (!hasChromeApi(params.isExtensionPage, "storage")) {
      if (includesPrivateNotionStorage(params.area, keys)) {
        return Result.fail(params.errorMessage);
      }
      return Result.succeed(
        fallbackStorageGet(params.area, keys.map(String)) as Partial<TData>
      ) as Result.Result<Partial<TData>, string>;
    }

    return await wrapChromeApi<Partial<TData>>((resolve, reject) => {
      const read =
        params.area === "sync" ? storageSyncGetEffective : storageLocalGet;
      read(keys).then((items) => resolve(items as Partial<TData>), reject);
    }, params.errorMessage);
  };
}

function storageWriteCallback(
  resolve: () => void,
  reject: (error: Error) => void
): () => void {
  return () => {
    const err = chrome.runtime.lastError;
    if (err) {
      reject(new Error(err.message));
      return;
    }
    resolve();
  };
}

function createStorageSetter<TData>(
  params: StorageHandlerParams
): (items: Partial<TData>) => Promise<Result.Result<void, string>> {
  return async (items) => {
    if (!hasChromeApi(params.isExtensionPage, "storage")) {
      if (includesPrivateNotionStorage(params.area, Object.keys(items))) {
        return Result.fail(params.errorMessage);
      }
      fallbackStorageSet(params.area, items as Record<string, unknown>);
      return Result.succeed();
    }

    return await wrapChromeApi<void>((resolve, reject) => {
      const write =
        params.area === "sync" ? storageSyncSetEffective : storageLocalSet;
      write(items as Record<string, unknown>).then(resolve, reject);
    }, params.errorMessage);
  };
}

function createStorageRemover(
  params: StorageHandlerParams
): (keys: string[] | string) => Promise<Result.Result<void, string>> {
  return async (keys) => {
    if (!hasChromeApi(params.isExtensionPage, "storage")) {
      if (
        includesPrivateNotionStorage(
          params.area,
          Array.isArray(keys) ? keys : [keys]
        )
      ) {
        return Result.fail(params.errorMessage);
      }
      fallbackStorageRemove(params.area, keys);
      return Result.succeed();
    }

    return await wrapChromeApi<void>((resolve, reject) => {
      getStorageArea(params.area).remove(
        keys,
        storageWriteCallback(resolve, reject)
      );
    }, params.errorMessage);
  };
}

export type PopupStorageRuntime = Pick<
  PopupRuntime,
  | "storageSyncGet"
  | "storageSyncSet"
  | "storageLocalGet"
  | "storageLocalSet"
  | "storageLocalRemove"
>;

export function createPopupStorage(
  isExtensionPage: boolean
): PopupStorageRuntime {
  return {
    storageLocalGet: createStorageGetter<LocalStorageData>({
      area: "local",
      errorMessage: t("popup.runtime.localReadFailed"),
      isExtensionPage,
    }),
    storageLocalRemove: createStorageRemover({
      area: "local",
      errorMessage: t("popup.runtime.localRemoveFailed"),
      isExtensionPage,
    }),
    storageLocalSet: createStorageSetter<LocalStorageData>({
      area: "local",
      errorMessage: t("popup.runtime.localSaveFailed"),
      isExtensionPage,
    }),
    storageSyncGet: createStorageGetter<SyncStorageData>({
      area: "sync",
      errorMessage: t("popup.runtime.syncReadFailed"),
      isExtensionPage,
    }),
    storageSyncSet: createStorageSetter<SyncStorageData>({
      area: "sync",
      errorMessage: t("popup.runtime.syncSaveFailed"),
      isExtensionPage,
    }),
  };
}
