import { useCallback } from "react";
import type { NotionEditSection } from "@/popup/panes";
import type { ClipTarget } from "@/popup/panes/notion/notionClipState";
import {
  canTryClipFrom,
  findNotionForm,
  type ListNotice,
  noticeAfterSaving,
  type OptionsView,
  viewAfterEditing,
} from "@/popup/panes/notion/notionOptionsView";
import type { NotionForm } from "@/schemas/notion";

type NotionOptionsEditingInput = {
  closeEditor: (formId?: string) => void;
  forms: NotionForm[] | null;
  requestLeave: (proceed: () => void) => void;
  setDirty: (dirty: boolean) => void;
  setForms: (forms: NotionForm[]) => void;
  setListNotice: (notice: ListNotice | null) => void;
  setView: (view: OptionsView | null) => void;
  view: OptionsView | null;
};

export function useNotionOptionsEditing({
  closeEditor,
  forms,
  requestLeave,
  setDirty,
  setForms,
  setListNotice,
  setView,
  view,
}: NotionOptionsEditingInput) {
  const editing = view?.type === "edit" ? view : undefined;
  const editedForm = editing?.form;
  const creating = view?.type === "new";
  const clippedFormId = view?.type === "clip" ? view.form.id : undefined;

  const editForm = useCallback(
    (form: NotionForm) => {
      setListNotice(null);
      setView({ form, origin: { from: "list" }, type: "edit" });
    },
    [setListNotice, setView]
  );
  const startClip = useCallback(
    (form: NotionForm) => {
      setListNotice(null);
      setView({ form, type: "clip" });
    },
    [setListNotice, setView]
  );
  const leaveEditor = useCallback(
    (current: NotionForm | undefined, focusId: string | undefined) => {
      const next = editing && viewAfterEditing(editing, current);
      if (next) {
        setDirty(false);
        setView(next);
      } else {
        closeEditor(focusId);
      }
    },
    [closeEditor, editing, setDirty, setView]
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
      setDirty(false);
      const saved = findNotionForm(updated, focusId);
      if (creating && saved) {
        setView({ form: saved, type: "created" });
        return;
      }
      if (editing) {
        setListNotice(noticeAfterSaving(editing));
      }
      leaveEditor(saved, focusId);
    },
    [creating, editing, leaveEditor, setDirty, setForms, setListNotice, setView]
  );
  const editFromClip = useCallback(
    (
      form: NotionForm,
      target: ClipTarget | null,
      section?: NotionEditSection
    ) => {
      setDirty(false);
      setView({
        form: findNotionForm(forms, form.id) ?? form,
        origin: { from: "clip", target },
        section,
        type: "edit",
      });
    },
    [forms, setDirty, setView]
  );
  const tryClip = useCallback(
    () =>
      requestLeave(() => {
        const saved = findNotionForm(forms, editedForm?.id) ?? editedForm;
        if (saved) {
          setDirty(false);
          startClip(saved);
        }
      }),
    [editedForm, forms, requestLeave, setDirty, startClip]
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
