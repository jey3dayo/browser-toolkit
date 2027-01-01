import { Result } from "@praha/byethrow";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { Button } from "@/components/shared/Button";
import { PaneCard } from "@/components/shared/Layout";
import { Hint } from "@/components/shared/Typography";
import { t } from "@/i18n";
import type { PopupRuntime } from "@/popup/runtime";
import { createVerifiedMutationRunner } from "@/popup/utils/verified_mutation";
import {
  type SyncSettingsWatcher,
  watchSyncSettings,
} from "@/popup/utils/watch_sync_settings";

export type ListLoadState = "loading" | "ready" | { retry: () => void };

export function useSyncList<T>(
  runtime: PopupRuntime,
  key: "contextActions" | "searchEngines",
  defaults: T[],
  normalize: (value: unknown) => T[],
  save: (next: T[]) => Promise<Result.Result<void, string>>
) {
  const [items, setItems] = useState<T[] | "loading" | "failed">("loading");
  const watcher = useRef<SyncSettingsWatcher | null>(null);
  const decode = useCallback(
    (stored: unknown): T[] =>
      stored === undefined ? defaults : normalize(stored),
    [defaults, normalize]
  );

  useEffect(() => {
    const current = watchSyncSettings(runtime, [key], {
      apply: (data) => setItems(decode(data[key])),
      fail: () => setItems("failed"),
    });
    watcher.current = current;
    return current.stop;
  }, [runtime, key, decode]);

  const list = Array.isArray(items) ? items : [];
  let loadState: ListLoadState = items === "loading" ? "loading" : "ready";
  if (items === "failed") {
    loadState = {
      retry: () => {
        setItems("loading");
        watcher.current?.reload();
      },
    };
  }

  const mutate = createVerifiedMutationRunner<T[]>({
    applyRollback: (previous) => {
      setItems(previous);
      watcher.current?.reload();
    },
    getCurrent: () => list,
    isPersisted: (stored, next) =>
      JSON.stringify(stored) === JSON.stringify(normalize(next)),
    lockName: key,
    readLatest: async () => {
      const data = await runtime.storageSyncGet([key]);
      return Result.isFailure(data) ? null : decode(data.value[key]);
    },
    save,
  });

  return { items: list, loadState, mutate, setItems };
}

export function SyncListPane({
  loadState,
  children,
  className,
}: {
  loadState: ListLoadState;
  children: ReactNode;
  className?: string;
}): React.JSX.Element {
  const card = useRef<HTMLDivElement>(null);
  const handleRetry = useCallback(() => {
    if (typeof loadState === "object") {
      card.current?.focus();
      loadState.retry();
    }
  }, [loadState]);
  return (
    <PaneCard className={className} ref={card} tabIndex={-1}>
      {loadState === "ready" && children}
      {loadState === "loading" && (
        <Hint aria-live="polite">{t("common.listLoading")}</Hint>
      )}
      {typeof loadState === "object" && (
        <>
          <Hint role="alert">{t("common.listLoadFailed")}</Hint>
          <Button
            type="button"
            size="small"
            variant="ghost"
            onClick={handleRetry}
          >
            {t("common.reload")}
          </Button>
        </>
      )}
    </PaneCard>
  );
}
