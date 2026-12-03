import type { NotionEditSection, NotionFocusRequest } from "@/popup/panes";
import type { ClipTarget } from "@/popup/panes/notion/notionClipState";
import type { NotionForm } from "@/schemas/notion";

type EditOrigin =
  | { from: "list" | "direct" }
  | { from: "clip"; target: ClipTarget | null };

export type EditingView = {
  type: "edit";
  form: NotionForm;
  origin: EditOrigin;
  section?: NotionEditSection;
};

export type OptionsView =
  | { type: "new" }
  | EditingView
  | { type: "created"; form: NotionForm }
  | { type: "clip"; form: NotionForm; resume?: ClipTarget };

export type ListNotice = "editFormMissing" | "savedReopenPopup";

type RequestedView = {
  focus: "notion-token" | "notion-forms" | null;
  notice: ListNotice | null;
  view: OptionsView | null;
};

export function findNotionForm(
  forms: NotionForm[] | null,
  formId: string | undefined
): NotionForm | undefined {
  return forms?.find(({ id }) => id === formId);
}

export function resolveNotionFocusRequest(
  { formId, section, target }: NotionFocusRequest,
  forms: NotionForm[] | null,
  hasToken: boolean
): RequestedView {
  if (target === "notion-new-form" && hasToken && forms) {
    return { focus: null, notice: null, view: { type: "new" } };
  }
  if (target === "notion-edit-form") {
    const form = findNotionForm(forms, formId);
    return form
      ? {
          focus: null,
          notice: null,
          view: { form, origin: { from: "direct" }, section, type: "edit" },
        }
      : {
          focus: "notion-forms",
          notice: forms ? "editFormMissing" : null,
          view: null,
        };
  }
  return {
    focus: target === "notion-forms" ? "notion-forms" : "notion-token",
    notice: null,
    view: null,
  };
}

export function viewAfterEditing(
  { origin }: EditingView,
  current: NotionForm | undefined
): OptionsView | null {
  return origin.from === "clip" && current
    ? { form: current, resume: origin.target ?? undefined, type: "clip" }
    : null;
}

export function noticeAfterSaving({ origin }: EditingView): ListNotice | null {
  return origin.from === "direct" ? "savedReopenPopup" : null;
}

export function canTryClipFrom(view: OptionsView | null): boolean {
  return view?.type === "edit" && view.origin.from !== "clip";
}
