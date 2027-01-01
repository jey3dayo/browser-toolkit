import { useCallback, useState } from "react";
import type { ContextAction, ContextActionKind } from "@/context_actions";
import { t } from "@/i18n";
import type {
  MutateActions,
  PersistActionsUpdate,
} from "@/popup/panes/actions/useActions";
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
  actionsById: Map<string, ContextAction>;
  setActions: (actions: ContextAction[]) => void;
  mutateActions: MutateActions;
  persistActionsUpdate: PersistActionsUpdate;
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

    const isNew = !editor.id;
    const nextId = editor.id || createActionId();
    const next: ContextAction = {
      id: nextId,
      kind: editor.kind,
      prompt,
      title,
    };

    setIsSaving(true);
    try {
      await params.mutateActions((base) => {
        const exists = base.some((action) => action.id === nextId);
        // 取り込みなどで対象が消えていたら、保存できたことにしない
        if (!(exists || isNew)) {
          params.notify.error(t("actions.errors.saveFailed"));
          return null;
        }
        const nextActions = exists
          ? base.map((action) => (action.id === nextId ? next : action))
          : [...base, next];
        return {
          applyNext: () => {},
          next: nextActions,
          onFailure: () => {
            params.notify.error(t("actions.errors.saveFailed"));
          },
          onSuccess: () => {
            params.setActions(nextActions);
            setEditor((current) =>
              current === editor ? { ...current, id: nextId } : current
            );
            params.notify.success(t("actions.success.saved"));
          },
        };
      });
    } finally {
      setIsSaving(false);
    }
  }, [
    editor,
    isSaving,
    params.mutateActions,
    params.notify,
    params.setActions,
  ]);

  const deleteEditor = useCallback(async (): Promise<void> => {
    if (!editor.id) {
      return;
    }

    await params.persistActionsUpdate(
      (base) => base.filter((action) => action.id !== editor.id),
      t("actions.success.deleted"),
      t("actions.errors.deleteFailed")
    );
  }, [editor.id, params.persistActionsUpdate]);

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
