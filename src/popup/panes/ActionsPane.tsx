import { useCallback, useLayoutEffect, useRef } from "react";
import { SortableList } from "@/components/SortableList";
import { Badge } from "@/components/shared/Badge";
import { ActionListItem, EditorPanel } from "@/components/shared/Layout";
import {
  ActionTitle,
  EditorTitle,
  EmptyMessage,
  Hint,
} from "@/components/shared/Typography";
import type { ContextAction } from "@/context_actions";
import { t } from "@/i18n";
import type { PaneNavigator } from "@/popup/panes";
import { ActionButtons } from "@/popup/panes/actions/ActionButtons";
import { ActionEditorPanel } from "@/popup/panes/actions/ActionEditorPanel";
import { ActionOutputPanel } from "@/popup/panes/actions/ActionOutputPanel";
import { ActionTargetAccordion } from "@/popup/panes/actions/ActionTargetAccordion";
import { useActionEditor } from "@/popup/panes/actions/useActionEditor";
import { useActionRunner } from "@/popup/panes/actions/useActionRunner";
import { useActions } from "@/popup/panes/actions/useActions";
import { SummaryRunStatus } from "@/popup/panes/SummaryRunStatus";
import { SyncListPane } from "@/popup/panes/SyncListPane";
import type { PopupRuntime } from "@/popup/runtime";
import { persistWithRollback } from "@/popup/utils/persist";
import type { Notifier } from "@/ui/toast";

export type ActionsPaneProps = {
  runtime: PopupRuntime;
  notify: Notifier;
  navigate: PaneNavigator;
};

export function ActionsPane(props: ActionsPaneProps): React.JSX.Element {
  const resetEditorStateRef = useRef<() => void>(() => {});

  const {
    actions,
    actionsById,
    setActions,
    persistActionsUpdate,
    resetActions,
    loadState,
  } = useActions({
    notify: props.notify,
    onEditorReset: () => {
      resetEditorStateRef.current();
    },
    runtime: props.runtime,
  });

  const {
    output,
    target,
    runAction,
    copyOutput,
    outputTitle,
    outputValue,
    canCopyOutput,
    targetSourceLabel,
    confirmation,
    busy,
    progressStartedAt,
    statusMessage,
  } = useActionRunner({
    actionsById,
    navigate: props.navigate,
    notify: props.notify,
    runtime: props.runtime,
  });

  const {
    editorId,
    editorTitle,
    editorKind,
    editorPrompt,
    isSaving,
    setEditorTitle,
    setEditorKind,
    setEditorPrompt,
    selectActionForEdit,
    saveEditor,
    deleteEditor,
    resetEditorState,
  } = useActionEditor({
    actions,
    actionsById,
    notify: props.notify,
    persistActionsUpdate,
    runtime: props.runtime,
    setActions,
  });
  useLayoutEffect(() => {
    resetEditorStateRef.current = resetEditorState;
  });

  const handleReorder = useCallback(
    async (reorderedActions: ContextAction[]): Promise<void> => {
      if (isSaving) {
        return;
      }

      await persistWithRollback({
        applyNext: () => setActions(reorderedActions),
        onFailure: () => props.notify.error(t("actions.reorder.saveFailed")),
        onSuccess: () => props.notify.success(t("actions.reorder.saved")),
        persist: () =>
          props.runtime.storageSyncSet({ contextActions: reorderedActions }),
        rollback: () => setActions(actions),
      });
    },
    [actions, isSaving, props.notify, props.runtime, setActions]
  );

  const handleRunAction = useCallback(
    (actionId: string, trigger: HTMLElement) => {
      runAction(actionId, trigger).catch(() => {});
    },
    [runAction]
  );

  const handleCopyOutput = useCallback(() => {
    copyOutput().catch(() => {});
  }, [copyOutput]);

  const handleChangeKind = useCallback(
    (next: Parameters<typeof setEditorKind>[0]) => {
      setEditorKind(next);
    },
    [setEditorKind]
  );

  const handleChangePrompt = useCallback(
    (next: string) => {
      setEditorPrompt(next);
    },
    [setEditorPrompt]
  );

  const handleChangeTitle = useCallback(
    (next: string) => {
      setEditorTitle(next);
    },
    [setEditorTitle]
  );

  const handleClearEditor = useCallback(() => {
    selectActionForEdit("");
  }, [selectActionForEdit]);

  const handleDeleteEditor = useCallback(() => {
    deleteEditor().catch(() => {});
  }, [deleteEditor]);

  const handleResetActions = useCallback(() => {
    resetActions().catch(() => {});
  }, [resetActions]);

  const handleSaveEditor = useCallback(() => {
    saveEditor().catch(() => {});
  }, [saveEditor]);

  const handleSelectActionId = useCallback(
    (nextId: string) => {
      selectActionForEdit(nextId);
    },
    [selectActionForEdit]
  );

  const handleReorderList = useCallback(
    (reordered: ContextAction[]) => {
      handleReorder(reordered).catch(() => {});
    },
    [handleReorder]
  );

  return (
    <SyncListPane loadState={loadState} className="actions-page">
      {output.status === "ready" ? (
        <Badge data-testid="action-source" variant="chipSoft">
          {output.sourceLabel}
        </Badge>
      ) : null}

      <Hint data-testid="template-vars">
        {t("actions.templateVars")} <code>{"{{text}}"}</code>{" "}
        <code>{"{{title}}"}</code> <code>{"{{url}}"}</code>{" "}
        <code>{"{{source}}"}</code>
      </Hint>

      <div className="summary-run-controls">
        <ActionButtons actions={actions} busy={busy} onRun={handleRunAction} />
        <SummaryRunStatus
          message={statusMessage}
          progressStartedAt={progressStartedAt}
        />
      </div>
      {confirmation}

      {output.status === "ready" && target ? (
        <ActionTargetAccordion
          sourceLabel={targetSourceLabel}
          target={target}
        />
      ) : null}

      <ActionOutputPanel
        canCopy={canCopyOutput}
        onCopy={handleCopyOutput}
        running={output.status === "running"}
        showEmpty={output.status === "idle"}
        title={outputTitle}
        value={outputValue}
      />

      <ActionEditorPanel
        actions={actions}
        editorId={editorId}
        editorKind={editorKind}
        editorPrompt={editorPrompt}
        editorTitle={editorTitle}
        isSaving={isSaving}
        onChangeKind={handleChangeKind}
        onChangePrompt={handleChangePrompt}
        onChangeTitle={handleChangeTitle}
        onClear={handleClearEditor}
        onDelete={handleDeleteEditor}
        onReset={handleResetActions}
        onSave={handleSaveEditor}
        onSelectActionId={handleSelectActionId}
      />

      <EditorPanel>
        <EditorTitle>{t("actions.reorder.title")}</EditorTitle>
        <Hint as="div">{t("actions.reorder.description")}</Hint>
        {actions.length > 0 ? (
          <SortableList
            disabled={isSaving}
            items={actions}
            onReorder={handleReorderList}
          >
            {(action) => (
              <ActionListItem>
                <ActionTitle>{action.title}</ActionTitle>
                <Badge variant="actionKind">
                  {action.kind === "text" && t("actions.kind.text")}
                  {action.kind === "event" && t("actions.kind.event")}
                </Badge>
              </ActionListItem>
            )}
          </SortableList>
        ) : (
          <EmptyMessage>{t("actions.reorder.empty")}</EmptyMessage>
        )}
      </EditorPanel>
    </SyncListPane>
  );
}
