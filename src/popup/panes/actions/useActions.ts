import { useCallback, useMemo } from "react";
import {
  type ContextAction,
  DEFAULT_CONTEXT_ACTIONS,
  normalizeContextActions,
} from "@/context_actions";
import { t } from "@/i18n";
import { type ListLoadState, useSyncList } from "@/popup/panes/SyncListPane";
import type { PopupRuntime } from "@/popup/runtime";
import { persistWithRollback } from "@/popup/utils/persist";
import type { Notifier } from "@/ui/toast";

export function useActions(params: {
  runtime: PopupRuntime;
  notify: Notifier;
  onEditorReset?: () => void;
}): {
  loadState: ListLoadState;
  actions: ContextAction[];
  actionsById: Map<string, ContextAction>;
  setActions: (actions: ContextAction[]) => void;
  persistActionsUpdate: (
    nextActions: ContextAction[],
    successMessage: string,
    failureMessage: string
  ) => Promise<void>;
  resetActions: () => Promise<void>;
} {
  const {
    items: actions,
    setItems: setActions,
    loadState,
  } = useSyncList(
    params.runtime,
    "contextActions",
    DEFAULT_CONTEXT_ACTIONS,
    normalizeContextActions
  );

  const actionsById = useMemo(
    () => new Map(actions.map((action) => [action.id, action])),
    [actions]
  );

  const persistActionsUpdate = useCallback(
    async (
      nextActions: ContextAction[],
      successMessage: string,
      failureMessage: string
    ): Promise<void> => {
      const previous = actions;
      await persistWithRollback({
        applyNext: () => {
          setActions(nextActions);
          params.onEditorReset?.();
        },
        onFailure: () => {
          params.notify.error(failureMessage);
        },
        onSuccess: () => {
          params.notify.success(successMessage);
        },
        persist: () =>
          params.runtime.storageSyncSet({
            contextActions: nextActions,
          }),
        rollback: () => {
          setActions(previous);
        },
      });
    },
    [actions, params.notify, params.onEditorReset, params.runtime, setActions]
  );

  const resetActions = useCallback(async (): Promise<void> => {
    await persistActionsUpdate(
      DEFAULT_CONTEXT_ACTIONS,
      t("actions.success.reset"),
      t("actions.errors.resetFailed")
    );
  }, [persistActionsUpdate]);

  return {
    actions,
    actionsById,
    loadState,
    persistActionsUpdate,
    resetActions,
    setActions,
  };
}
