import { type Dispatch, useCallback } from "react";
import type { NotionEditSection } from "@/popup/panes";
import type { ClipTarget } from "@/popup/panes/notion/notionClipState";
import type { NotionOptionsAction } from "@/popup/panes/notion/notionOptionsState";
import {
  canTryClipFrom,
  findNotionForm,
  noticeAfterSaving,
  type OptionsView,
  viewAfterEditing,
} from "@/popup/panes/notion/notionOptionsView";
import type { NotionForm } from "@/schemas/notion";

type NotionOptionsEditingInput = {
  closeEditor: (formId?: string) => void;
  dispatch: Dispatch<NotionOptionsAction>;
  forms: NotionForm[] | null;
  requestLeave: (proceed: () => void) => void;
  setForms: (forms: NotionForm[]) => void;
  view: OptionsView | null;
};

export function useNotionOptionsEditing({
  closeEditor,
  dispatch,
  forms,
  requestLeave,
  setForms,
  view,
}: NotionOptionsEditingInput) {
  const editing = view?.type === "edit" ? view : undefined;
  const editedForm = editing?.form;
  const creating = view?.type === "new";
  const clippedFormId = view?.type === "clip" ? view.form.id : undefined;

  const editForm = useCallback(
    (form: NotionForm) => {
      dispatch({
        type: "viewOpened",
        view: { form, origin: { from: "list" }, type: "edit" },
      });
    },
    [dispatch]
  );
  const startClip = useCallback(
    (form: NotionForm) => {
      dispatch({ type: "viewOpened", view: { form, type: "clip" } });
    },
    [dispatch]
  );
  const leaveEditor = useCallback(
    (current: NotionForm | undefined, focusId: string | undefined) => {
      const next = editing && viewAfterEditing(editing, current);
      if (next) {
        dispatch({ type: "viewSwitched", view: next });
      } else {
        closeEditor(focusId);
      }
    },
    [closeEditor, dispatch, editing]
  );
  const cancelEditing = useCallback(
    () =>
      requestLeave(() =>
        leaveEditor(findNotionForm(forms, editedForm?.id), editedForm?.id)
      ),
    [editedForm?.id, forms, leaveEditor, requestLeave]
  );
  const finishEditing = useCallback(
    (updated: NotionForm[], focusId: string) => {
      setForms(updated);
      dispatch({ dirty: false, type: "dirtyChanged" });
      const saved = findNotionForm(updated, focusId);
      if (creating && saved) {
        dispatch({ form: saved, type: "formCreated" });
        return;
      }
      if (editing) {
        dispatch({ notice: noticeAfterSaving(editing), type: "noticeSet" });
      }
      leaveEditor(saved, focusId);
    },
    [creating, dispatch, editing, leaveEditor, setForms]
  );
  const editFromClip = useCallback(
    (
      form: NotionForm,
      target: ClipTarget | null,
      section?: NotionEditSection
    ) => {
      dispatch({
        type: "viewSwitched",
        view: {
          form: findNotionForm(forms, form.id) ?? form,
          origin: { from: "clip", target },
          section,
          type: "edit",
        },
      });
    },
    [dispatch, forms]
  );
  const tryClip = useCallback(
    () =>
      requestLeave(() => {
        const saved = findNotionForm(forms, editedForm?.id) ?? editedForm;
        if (saved) {
          dispatch({ dirty: false, type: "dirtyChanged" });
          startClip(saved);
        }
      }),
    [dispatch, editedForm, forms, requestLeave, startClip]
  );
  const backFromClip = useCallback(
    () => closeEditor(clippedFormId),
    [clippedFormId, closeEditor]
  );

  return {
    backFromClip,
    cancelEditing,
    editForm,
    editFromClip,
    editing,
    finishEditing,
    startClip,
    tryClip: canTryClipFrom(view) ? tryClip : undefined,
  };
}
