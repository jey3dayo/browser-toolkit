// image-zoom などの小さなバンドルからも読み込むため、i18n に依存させない
import { isRecord } from "@/utils/guards";

export const FALLBACK_KEYS_MARKER = "__storage_fallback_keys__";

type Changes = Record<string, chrome.storage.StorageChange>;

function getItems(
  area: "local" | "sync",
  keys: string[]
): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    chrome.storage[area].get(keys, (items) => {
      const err = chrome.runtime?.lastError;
      if (err) {
        reject(new Error(err.message));
        return;
      }
      resolve(isRecord(items) ? items : {});
    });
  });
}

export async function readFallbackKeys(): Promise<Set<string>> {
  const marker = (await getItems("local", [FALLBACK_KEYS_MARKER]))[
    FALLBACK_KEYS_MARKER
  ];
  return new Set(Array.isArray(marker) ? marker : []);
}

// マーカーを読めないときは、古い sync の値を返さず失敗する
export async function storageSyncGetEffective(
  keys: string[]
): Promise<Record<string, unknown>> {
  const syncItems = await getItems("sync", keys);
  const fallbackKeys = await readFallbackKeys();
  const keysInLocal = keys.filter((key) => fallbackKeys.has(key));
  const localItems =
    keysInLocal.length > 0 ? await getItems("local", keysInLocal) : {};
  return { ...syncItems, ...localItems };
}

function pickChanges(
  changes: Changes,
  keys: readonly string[],
  accepts: (key: string, change: chrome.storage.StorageChange) => boolean
): Changes {
  return Object.fromEntries(
    Object.entries(changes).filter(
      ([key, change]) => keys.includes(key) && accepts(key, change)
    )
  );
}

// クォータ超過で local へ退避された sync 設定は、sync の onChanged では届かない
export function addSyncSettingsListener(
  keys: readonly string[],
  onChange: (changes: Changes) => void
): () => void {
  const onChanged = globalThis.chrome?.storage?.onChanged;
  const notify = (changes: Changes): void => {
    if (Object.keys(changes).length > 0) {
      onChange(changes);
    }
  };
  const listener = (changes: Changes, areaName: string): void => {
    if (areaName === "sync") {
      notify(pickChanges(changes, keys, () => true));
      return;
    }
    if (areaName !== "local" || !keys.some((key) => key in changes)) {
      return;
    }
    readFallbackKeys().then(
      (fallbackKeys) => {
        // 退避の解除で写しが消えた場合も、読み直しが必要
        notify(
          pickChanges(changes, keys, (key, { newValue, oldValue }) =>
            newValue === undefined
              ? oldValue !== undefined
              : fallbackKeys.has(key)
          )
        );
      },
      () => undefined
    );
  };
  onChanged?.addListener(listener);
  return () => onChanged?.removeListener(listener);
}
