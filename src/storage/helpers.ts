import { Result } from "@praha/byethrow";
import { storageSyncGetEffective } from "@/storage/sync_fallback";
import { toErrorMessage } from "@/utils/errors";

export type StorageError =
  { type: "unavailable" } | { type: "runtime-error"; message: string };

export function storageSyncGet<T = unknown>(
  keys: string[]
): Promise<Result.Result<T, StorageError>> {
  if (!(chrome.storage?.sync && chrome.storage.local)) {
    return Promise.resolve(Result.fail({ type: "unavailable" }));
  }
  return storageSyncGetEffective(keys).then(
    (items) => Result.succeed(items as T),
    (error: unknown) =>
      Result.fail({
        message: toErrorMessage(error, "Unknown error"),
        type: "runtime-error",
      })
  );
}

export function storageLocalGet<T = unknown>(
  keys: string[]
): Promise<Result.Result<T, StorageError>> {
  return new Promise((resolve) => {
    if (!chrome.storage?.local) {
      resolve(Result.fail({ type: "unavailable" }));
      return;
    }

    chrome.storage.local.get(keys, (items) => {
      const err = chrome.runtime?.lastError;
      if (err) {
        resolve(
          Result.fail({
            message: err.message ?? "Unknown error",
            type: "runtime-error",
          })
        );
        return;
      }
      resolve(Result.succeed(items as T));
    });
  });
}

export function storageLocalSet(
  items: Record<string, unknown>
): Promise<Result.Result<void, StorageError>> {
  return new Promise((resolve) => {
    if (!chrome.storage?.local) {
      resolve(Result.fail({ type: "unavailable" }));
      return;
    }

    chrome.storage.local.set(items, () => {
      const err = chrome.runtime.lastError;
      if (err) {
        resolve(
          Result.fail({
            message: err.message ?? "Unknown error",
            type: "runtime-error",
          })
        );
        return;
      }
      resolve(Result.succeed(undefined));
    });
  });
}
