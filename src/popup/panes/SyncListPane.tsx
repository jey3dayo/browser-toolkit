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

export type ListLoadState = "loading" | "ready" | { retry: () => void };

export function useSyncList<T>(
  runtime: PopupRuntime,
  key: "contextActions" | "searchEngines",
  defaults: T[],
  normalize: (value: unknown) => T[]
) {
  const [items, setItems] = useState<T[] | "loading" | "failed">("loading");
  const loading = items === "loading";

  useEffect(() => {
    if (!loading) {
      return;
    }
    let cancelled = false;
    const load = async () => {
      const data = await runtime.storageSyncGet([key]);
      if (cancelled) {
        return;
      }
      if (Result.isFailure(data)) {
        setItems("failed");
        return;
      }
      const stored = data.value[key];
      setItems(stored === undefined ? defaults : normalize(stored));
    };
    load().catch(() => {
      if (!cancelled) {
        setItems("failed");
      }
    });
    return () => {
      cancelled = true;
    };
  }, [runtime, key, defaults, normalize, loading]);

  let loadState: ListLoadState = loading ? "loading" : "ready";
  if (items === "failed") {
    loadState = { retry: () => setItems("loading") };
  }
  return { items: Array.isArray(items) ? items : [], loadState, setItems };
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
