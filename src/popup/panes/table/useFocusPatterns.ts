import { Result } from "@praha/byethrow";
import { type Dispatch, type SetStateAction, useEffect, useState } from "react";
import {
  type DomainPatternConfig,
  normalizeDomainPatternConfigs,
} from "@/domain-pattern-configs";
import {
  normalizeFocusOverridePatterns,
  toFocusOverrideMatchPattern,
} from "@/focus-override/patterns";
import { t } from "@/i18n";
import type { PopupPaneBaseProps } from "@/popup/panes/types";
import { persistWithRollback } from "@/popup/utils/persist";

export type UseFocusPatternsResult = {
  focusPatternAddError: string | null;
  focusPatternInput: string;
  setFocusPatternInput: (value: string) => void;
  addFocusPattern: () => Promise<void>;
  removeFocusPattern: (pattern: string) => Promise<void>;
};

type UseFocusPatternsOptions = {
  focusPatternsState: [string[], Dispatch<SetStateAction<string[]>>];
  setPatterns: (patterns: DomainPatternConfig[]) => void;
  runFocusDiagnostic: (showToast: boolean) => Promise<void>;
  requestFocusDiagnostic: (showToast: boolean) => void;
  syncFocusPatternsRef: (patterns: string[]) => void;
};

export function useFocusPatterns(
  props: PopupPaneBaseProps,
  {
    focusPatternsState,
    setPatterns,
    runFocusDiagnostic,
    requestFocusDiagnostic,
    syncFocusPatternsRef,
  }: UseFocusPatternsOptions
): UseFocusPatternsResult {
  const [focusPatterns, setFocusPatterns] = focusPatternsState;
  const [focusPatternInput, setFocusPatternInputValue] = useState("");
  const [focusPatternAddError, setFocusPatternAddError] = useState<
    string | null
  >(null);

  const setFocusPatternInput = (value: string): void => {
    setFocusPatternInputValue(value);
    setFocusPatternAddError(null);
  };

  useEffect(() => {
    let cancelled = false;
    const markFocusPatternsHydrated = (): void => {
      if (!cancelled) {
        requestFocusDiagnostic(false);
      }
    };

    (async () => {
      const data = await props.runtime.storageSyncGet([
        "domainPatternConfigs",
        "focusOverridePatterns",
      ]);
      if (Result.isFailure(data)) {
        markFocusPatternsHydrated();
        return;
      }
      if (cancelled) {
        return;
      }
      const configsResult = normalizeDomainPatternConfigs(data.value);
      if (Result.isSuccess(configsResult)) {
        setPatterns(configsResult.value.slice(0, 200));
      }
      const focusPatternsResult = normalizeFocusOverridePatterns(data.value);
      if (Result.isSuccess(focusPatternsResult)) {
        syncFocusPatternsRef(focusPatternsResult.value);
        setFocusPatterns(focusPatternsResult.value);
      }
      markFocusPatternsHydrated();
    })().catch(() => {
      markFocusPatternsHydrated();
    });

    return () => {
      cancelled = true;
    };
  }, [
    props.runtime,
    requestFocusDiagnostic,
    setPatterns,
    syncFocusPatternsRef,
    setFocusPatterns,
  ]);

  const parseFocusPatternInput = (): string | null => {
    const raw = focusPatternInput.trim();
    if (!raw) {
      setFocusPatternAddError(t("tablePane.errors.patternRequired"));
      return null;
    }
    const matchPatternResult = toFocusOverrideMatchPattern(raw);
    if (Result.isFailure(matchPatternResult)) {
      setFocusPatternAddError(matchPatternResult.error);
      return null;
    }
    return raw;
  };

  const addFocusPattern = async (): Promise<void> => {
    const raw = parseFocusPatternInput();
    if (!raw) {
      return;
    }
    if (focusPatterns.includes(raw)) {
      setFocusPatternAddError(t("tablePane.info.duplicate"));
      return;
    }

    const next = [...focusPatterns, raw];
    const saved = await persistWithRollback({
      applyNext: () => {
        setFocusPatterns(next);
        setFocusPatternInput("");
      },
      onFailure: () => {
        props.notify.error(t("tablePane.errors.addFailed"));
      },
      persist: () =>
        props.runtime.storageSyncSet({ focusOverridePatterns: next }),
      rollback: () => {
        setFocusPatterns(focusPatterns);
      },
    });

    if (!saved) {
      return;
    }
    syncFocusPatternsRef(next);
    const activeTab = await props.runtime
      .getActiveTab()
      .catch(() => Result.succeed(null));
    const tab = Result.isSuccess(activeTab) ? activeTab.value : null;
    const url = tab?.pendingUrl ? undefined : tab?.url;
    props.notify.success(
      t(
        url && props.runtime.matchesFocusOverridePatterns([raw], url)
          ? "tablePane.success.addedReload"
          : "tablePane.success.added"
      )
    );
    await runFocusDiagnostic(false);
  };

  const removeFocusPattern = async (pattern: string): Promise<void> => {
    const next = focusPatterns.filter((item) => item !== pattern);
    const saved = await persistWithRollback({
      applyNext: () => {
        setFocusPatterns(next);
      },
      onFailure: () => {
        props.notify.error(t("tablePane.errors.deleteFailed"));
      },
      onSuccess: () => {
        props.notify.success(t("tablePane.success.deleted"));
      },
      persist: () =>
        props.runtime.storageSyncSet({ focusOverridePatterns: next }),
      rollback: () => {
        setFocusPatterns(focusPatterns);
      },
    });

    if (saved) {
      await runFocusDiagnostic(false);
    }
  };

  return {
    addFocusPattern,
    focusPatternAddError,
    focusPatternInput,
    removeFocusPattern,
    setFocusPatternInput,
  };
}
