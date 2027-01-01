import { Result } from "@praha/byethrow";
import type { PopupRuntime } from "@/popup/runtime";
import { addSyncSettingsListener } from "@/storage/sync_fallback";
import type { SyncStorageData } from "@/storage/types";

export type SyncSettingsWatcher = {
  reload: () => void;
  stop: () => void;
};

export function watchSyncSettings(
  runtime: Pick<PopupRuntime, "storageSyncGet">,
  keys: (keyof SyncStorageData)[],
  handlers: {
    apply: (data: Partial<SyncStorageData>) => void;
    fail?: () => void;
    reportError?: (error: unknown) => void;
  }
): SyncSettingsWatcher {
  let stopped = false;
  // 読み取りが追い越されても、後から始めた読み取りの結果を残す
  let startedReads = 0;
  let appliedRead = 0;

  // 一度表示できた後の読み直しの失敗は、表示中の値を残す
  const failBeforeFirstValue = (): void => {
    if (!stopped && appliedRead === 0) {
      handlers.fail?.();
    }
  };

  const read = async (): Promise<void> => {
    startedReads += 1;
    const current = startedReads;
    const data = await runtime.storageSyncGet(keys);
    if (stopped || current < appliedRead) {
      return;
    }
    if (Result.isFailure(data)) {
      failBeforeFirstValue();
      return;
    }
    appliedRead = current;
    handlers.apply(data.value);
  };

  const reload = (): void => {
    read().catch((error: unknown) => {
      failBeforeFirstValue();
      handlers.reportError?.(error);
    });
  };

  reload();
  const stopListening = addSyncSettingsListener(keys, reload);

  return {
    reload,
    stop: () => {
      stopped = true;
      stopListening();
    },
  };
}
