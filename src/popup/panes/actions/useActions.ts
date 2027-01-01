import { useCallback, useMemo } from "react";
import {
  type ContextAction,
  DEFAULT_CONTEXT_ACTIONS,
  normalizeContextActions,
} from "@/context_actions";
import { t } from "@/i18n";
import { type ListLoadState, useSyncList } from "@/popup/panes/SyncListPane";
import type { PopupRuntime } from "@/popup/runtime";
import type { PreparedMutation } from "@/popup/utils/verified_mutation";
import type { Notifier } from "@/ui/toast";

export type MutateActions = (
  prepare: (base: ContextAction[]) => PreparedMutation<ContextAction[]> | null
) => Promise<void>;

export type PersistActionsUpdate = (
  update: (base: ContextAction[]) => ContextAction[],
  successMessage: string,
  failureMessage: string
) => Promise<void>;

export function useActions(params: {
  runtime: PopupRuntime;
  notify: Notifier;
  onEditorReset?: () => void;
}): {
  loadState: ListLoadState;
  actions: ContextAction[];
  actionsById: Map<string, ContextAction>;
  setActions: (actions: ContextAction[]) => void;
  mutateActions: MutateActions;
  persistActionsUpdate: PersistActionsUpdate;
  resetActions: () => Promise<void>;
} {
  const saveActions = useCallback(
    (nextActions: ContextAction[]) =>
      params.runtime.storageSyncSet({ contextActions: nextActions }),
    [params.runtime]
  );
  const {
    items: actions,
    setItems: setActions,
    loadState,
    mutate: mutateActions,
  } = useSyncList(
    params.runtime,
    "contextActions",
    DEFAULT_CONTEXT_ACTIONS,
    normalizeContextActions,
    saveActions
  );

  const actionsById = useMemo(
    () => new Map(actions.map((action) => [action.id, action])),
    [actions]
  );

  const persistActionsUpdate: PersistActionsUpdate = (
    update,
    successMessage,
    failureMessage
  ) =>
    mutateActions((base) => {
      const next = update(base);
      return {
        applyNext: () => {
          setActions(next);
          params.onEditorReset?.();
        },
        next,
        onFailure: () => {
          params.notify.error(failureMessage);
        },
        onSuccess: () => {
          params.notify.success(successMessage);
        },
      };
    });

  const resetActions = (): Promise<void> =>
    persistActionsUpdate(
      () => DEFAULT_CONTEXT_ACTIONS,
      t("actions.success.reset"),
      t("actions.errors.resetFailed")
    );

  return {
    actions,
    actionsById,
    loadState,
    mutateActions,
    persistActionsUpdate,
    resetActions,
    setActions,
  };
}
