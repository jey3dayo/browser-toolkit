import { Result } from "@praha/byethrow";
import { useCallback, useState } from "react";
import type { ContextAction, ContextActionKind } from "@/context_actions";
import { t } from "@/i18n";
import type { PopupRuntime } from "@/popup/runtime";
import { requireTrimmedString } from "@/popup/utils/required-input";
import type { Notifier } from "@/ui/toast";

const EMPTY_EDITOR_STATE: ContextAction = {
  id: "",
  kind: "text",
  prompt: "",
  title: "",
};

function createActionId(): string {
  const uuid =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  return `custom:${uuid}`;
}

export function useActionEditor(params: {
  actions: ContextAction[];
  actionsById: Map<string, ContextAction>;
  setActions: (actions: ContextAction[]) => void;
  persistActionsUpdate: (
    nextActions: ContextAction[],
    successMessage: string,
    failureMessage: string
  ) => Promise<void>;
  runtime: PopupRuntime;
  notify: Notifier;
}): {
  editorId: string;
  editorTitle: string;
  editorKind: ContextActionKind;
  editorPrompt: string;
  isSaving: boolean;
  setEditorTitle: (title: string) => void;
  setEditorKind: (kind: ContextActionKind) => void;
  setEditorPrompt: (prompt: string) => void;
  selectActionForEdit: (nextId: string) => void;
  saveEditor: () => Promise<void>;
  deleteEditor: () => Promise<void>;
  resetEditorState: () => void;
} {
  const [editor, setEditor] = useState<ContextAction>(EMPTY_EDITOR_STATE);
  const [isSaving, setIsSaving] = useState(false);

  const resetEditorState = useCallback((): void => {
    setEditor(EMPTY_EDITOR_STATE);
  }, []);

  const selectActionForEdit = useCallback(
    (nextId: string): void => {
      if (!nextId) {
        resetEditorState();
        return;
      }
      const action = params.actionsById.get(nextId);
      if (!action) {
        return;
      }
      setEditor({
        id: action.id,
        kind: action.kind,
        prompt: action.prompt,
        title: action.title,
      });
    },
    [params.actionsById, resetEditorState]
  );

  const saveEditor = useCallback(async (): Promise<void> => {
    if (isSaving) {
      return;
    }

    const title = requireTrimmedString({
      emptyMessage: t("actions.errors.titleRequired"),
      notify: params.notify,
      value: editor.title,
    });
    if (!title) {
      return;
    }

    const { prompt } = editor;
    if (editor.kind === "text") {
      const hasPrompt = requireTrimmedString({
        emptyMessage: t("actions.errors.promptRequired"),
        notify: params.notify,
        value: prompt,
      });
      if (!hasPrompt) {
        return;
      }
    }

    const nextId = editor.id || createActionId();
    const next: ContextAction = {
      id: nextId,
      kind: editor.kind,
      prompt,
      title,
    };

    const nextActions = editor.id
      ? params.actions.map((action) =>
          action.id === editor.id ? next : action
        )
      : [...params.actions, next];

    setIsSaving(true);
    try {
      const result = await params.runtime.storageSyncSet({
        contextActions: nextActions,
      });
      if (Result.isFailure(result)) {
        params.notify.error(t("actions.errors.saveFailed"));
        return;
      }

      params.setActions(nextActions);
      setEditor((current) =>
        current === editor ? { ...current, id: nextId } : current
      );
      params.notify.success(t("actions.success.saved"));
    } finally {
      setIsSaving(false);
    }
  }, [
    editor,
    isSaving,
    params.actions,
    params.notify,
    params.runtime,
    params.setActions,
  ]);

  const deleteEditor = useCallback(async (): Promise<void> => {
    if (!editor.id) {
      return;
    }

    const nextActions = params.actions.filter(
      (action) => action.id !== editor.id
    );
    await params.persistActionsUpdate(
      nextActions,
      t("actions.success.deleted"),
      t("actions.errors.deleteFailed")
    );
  }, [editor.id, params.actions, params.persistActionsUpdate]);

  return {
    deleteEditor,
    editorId: editor.id,
    editorKind: editor.kind,
    editorPrompt: editor.prompt,
    editorTitle: editor.title,
    isSaving,
    resetEditorState,
    saveEditor,
    selectActionForEdit,
    setEditorKind: (kind) => {
      setEditor((current) => ({ ...current, kind }));
    },
    setEditorPrompt: (prompt) => {
      setEditor((current) => ({ ...current, prompt }));
    },
    setEditorTitle: (title) => {
      setEditor((current) => ({ ...current, title }));
    },
  };
}
