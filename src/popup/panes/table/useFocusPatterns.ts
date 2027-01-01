import { Result } from "@praha/byethrow";
import {
  type Dispatch,
  type SetStateAction,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  type DomainPatternConfig,
  normalizeDomainPatternConfigs,
} from "@/domain-pattern-configs";
import {
  normalizeFocusOverridePatterns,
  toFocusOverrideMatchPattern,
} from "@/focus-override/patterns";
import { t } from "@/i18n";
import { MAX_LISTED_PATTERNS } from "@/popup/panes/table/useDomainPatterns";
import type { PopupPaneBaseProps } from "@/popup/panes/types";
import { createVerifiedMutationRunner } from "@/popup/utils/verified_mutation";
import { watchSyncSettings } from "@/popup/utils/watch_sync_settings";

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

  // 表示中の一覧。読み直しで内容が変わったときだけ診断をやり直す
  const shownPatterns = useRef<string | null>(null);

  useEffect(() => {
    shownPatterns.current = null;
    const diagnoseIfChanged = (signature: string): void => {
      if (shownPatterns.current !== signature) {
        shownPatterns.current = signature;
        requestFocusDiagnostic(false);
      }
    };

    return watchSyncSettings(
      props.runtime,
      ["domainPatternConfigs", "focusOverridePatterns"],
      {
        apply: (data) => {
          const configs = normalizeDomainPatternConfigs(data);
          if (Result.isSuccess(configs)) {
            setPatterns(configs.value.slice(0, MAX_LISTED_PATTERNS));
          }
          const focus = normalizeFocusOverridePatterns(data);
          if (Result.isSuccess(focus)) {
            syncFocusPatternsRef(focus.value);
            setFocusPatterns(focus.value);
          }
          diagnoseIfChanged(JSON.stringify(focus));
        },
        fail: () => diagnoseIfChanged(""),
        reportError: () => {},
      }
    ).stop;
  }, [
    props.runtime,
    requestFocusDiagnostic,
    setPatterns,
    syncFocusPatternsRef,
    setFocusPatterns,
  ]);

  const showFocusPatterns = (next: string[]): void => {
    shownPatterns.current = JSON.stringify(Result.succeed(next));
    setFocusPatterns(next);
  };

  const runFocusMutation = createVerifiedMutationRunner<string[]>({
    applyRollback: showFocusPatterns,
    getCurrent: () => focusPatterns,
    isPersisted: (stored, next) => {
      const expected = normalizeFocusOverridePatterns({
        focusOverridePatterns: next,
      });
      return (
        Result.isSuccess(expected) &&
        JSON.stringify(stored) === JSON.stringify(expected.value)
      );
    },
    lockName: "focusOverridePatterns",
    readLatest: async () => {
      const data = await props.runtime.storageSyncGet([
        "focusOverridePatterns",
      ]);
      if (Result.isFailure(data)) {
        return null;
      }
      const focus = normalizeFocusOverridePatterns(data.value);
      return Result.isSuccess(focus) ? focus.value : null;
    },
    save: (next) =>
      props.runtime.storageSyncSet({ focusOverridePatterns: next }),
  });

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
    let submitted = false;
    let saved: string[] | null = null;
    await runFocusMutation((base) => {
      const exists = base.includes(raw);
      if (exists && !submitted) {
        setFocusPatternAddError(t("tablePane.info.duplicate"));
        return null;
      }
      submitted = true;
      const next = exists ? base : [...base, raw];
      return {
        applyNext: () => {
          showFocusPatterns(next);
          setFocusPatternInput("");
        },
        next,
        onFailure: () => {
          props.notify.error(t("tablePane.errors.addFailed"));
        },
        onSuccess: () => {
          saved = next;
        },
      };
    });

    if (!saved) {
      return;
    }
    syncFocusPatternsRef(saved);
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
    let saved: string[] | null = null;
    await runFocusMutation((base) => {
      const next = base.filter((item) => item !== pattern);
      return {
        applyNext: () => {
          showFocusPatterns(next);
        },
        next,
        onFailure: () => {
          props.notify.error(t("tablePane.errors.deleteFailed"));
        },
        onSuccess: () => {
          saved = next;
          props.notify.success(t("tablePane.success.deleted"));
        },
      };
    });

    if (saved) {
      syncFocusPatternsRef(saved);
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
