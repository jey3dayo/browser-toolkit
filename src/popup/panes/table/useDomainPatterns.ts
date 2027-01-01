import { Result } from "@praha/byethrow";
import { useState } from "react";
import {
  type DomainPatternConfig,
  normalizeDomainPatternConfigs,
} from "@/domain-pattern-configs";
import { t } from "@/i18n";
import type { PopupPaneBaseProps } from "@/popup/panes/types";
import type { EnableTableSortMessage } from "@/popup/runtime";
import { createVerifiedMutationRunner } from "@/popup/utils/verified_mutation";

export type UseDomainPatternsResult = {
  patterns: DomainPatternConfig[];
  addError: string | null;
  patternInput: string;
  setPatternInput: (value: string) => void;
  setPatterns: (patterns: DomainPatternConfig[]) => void;
  enableNow: () => Promise<void>;
  togglePatternRowFilter: (pattern: string, checked: boolean) => Promise<void>;
  addPattern: () => Promise<void>;
  removePattern: (pattern: string) => Promise<void>;
};

export const MAX_LISTED_PATTERNS = 200;

export function useDomainPatterns(
  props: PopupPaneBaseProps
): UseDomainPatternsResult {
  const [patterns, setPatterns] = useState<DomainPatternConfig[]>([]);
  const [patternInput, setPatternInputValue] = useState("");
  const [addError, setAddError] = useState<string | null>(null);

  const setPatternInput = (value: string): void => {
    setPatternInputValue(value);
    setAddError(null);
  };

  const enableNow = async (): Promise<void> => {
    const tabIdResult = await props.runtime.getActiveTabId();
    if (Result.isFailure(tabIdResult)) {
      props.notify.error(tabIdResult.error);
      return;
    }
    const tabId = tabIdResult.value;
    if (tabId === null) {
      props.notify.error(t("popup.currentTabUnavailable"));
      return;
    }

    const sent = await props.runtime.sendMessageToTab<
      EnableTableSortMessage,
      unknown
    >(tabId, { action: "enableTableSort" });
    if (Result.isFailure(sent)) {
      props.notify.error(sent.error);
      return;
    }

    props.notify.success(t("tablePane.success.enabled"));
  };

  const showPatterns = (next: DomainPatternConfig[]): void => {
    setPatterns(next.slice(0, MAX_LISTED_PATTERNS));
  };

  const runPatternMutation = createVerifiedMutationRunner<
    DomainPatternConfig[]
  >({
    applyRollback: showPatterns,
    getCurrent: () => patterns,
    isPersisted: (stored, next) => {
      const expected = normalizeDomainPatternConfigs({
        domainPatternConfigs: next,
      });
      return (
        Result.isSuccess(expected) &&
        JSON.stringify(stored) === JSON.stringify(expected.value)
      );
    },
    lockName: "domainPatternConfigs",
    readLatest: async () => {
      const data = await props.runtime.storageSyncGet(["domainPatternConfigs"]);
      if (Result.isFailure(data)) {
        return null;
      }
      const configs = normalizeDomainPatternConfigs(data.value);
      return Result.isSuccess(configs) ? configs.value : null;
    },
    save: (next) =>
      props.runtime.storageSyncSet({ domainPatternConfigs: next }),
  });

  const togglePatternRowFilter = (
    pattern: string,
    checked: boolean
  ): Promise<void> =>
    runPatternMutation((base) => {
      const next = base.map((config) =>
        config.pattern === pattern
          ? { ...config, enableRowFilter: checked }
          : config
      );
      return {
        applyNext: () => {
          showPatterns(next);
        },
        next,
        onFailure: () => {
          props.notify.error(t("tablePane.errors.saveFailed"));
        },
      };
    });

  const addPattern = async (): Promise<void> => {
    const raw = patternInput.trim();
    if (!raw) {
      setAddError(t("tablePane.errors.patternRequired"));
      return;
    }

    let submitted = false;
    await runPatternMutation((base) => {
      const exists = base.some((config) => config.pattern === raw);
      if (exists && !submitted) {
        setAddError(t("tablePane.info.duplicate"));
        return null;
      }
      submitted = true;
      const next = exists
        ? base
        : [...base, { enableRowFilter: false, pattern: raw }];
      return {
        applyNext: () => {
          showPatterns(next);
          setPatternInput("");
        },
        next,
        onFailure: () => {
          props.notify.error(t("tablePane.errors.addFailed"));
        },
        onSuccess: () => {
          props.notify.success(t("tablePane.success.added"));
        },
      };
    });
  };

  const removePattern = (pattern: string): Promise<void> =>
    runPatternMutation((base) => {
      const next = base.filter((config) => config.pattern !== pattern);
      return {
        applyNext: () => {
          showPatterns(next);
        },
        next,
        onFailure: () => {
          props.notify.error(t("tablePane.errors.deleteFailed"));
        },
        onSuccess: () => {
          props.notify.success(t("tablePane.success.deleted"));
        },
      };
    });

  return {
    addError,
    addPattern,
    enableNow,
    patternInput,
    patterns,
    removePattern,
    setPatternInput,
    setPatterns,
    togglePatternRowFilter,
  };
}
