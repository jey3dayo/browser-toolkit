import {
  type NotionClipDraft,
  updateNotionClipSchema,
} from "@/popup/panes/notion/notionClipInput";
import {
  type NotionPropertyErrors,
  validateNotionPropertyInput,
} from "@/popup/panes/notion/notionPropertyValues";
import type {
  NotionCreatedPage,
  NotionCreatePageInput,
  NotionError,
  NotionExistingPages,
  NotionForm,
} from "@/schemas/notion";

export type LocalClipState =
  | { status: "loading" | "error" }
  | {
      status: "ready";
      token: string;
      forms: NotionForm[];
      lastFormId: string | undefined;
      connectionRevision: number;
    };

export type EditingClip = {
  screen: "editing";
  draft: NotionClipDraft;
  initialInput: NotionCreatePageInput;
  busy?: { kind: "save" | "refresh"; startedAt: number };
  error?: NotionError;
  existing?: NotionExistingPages;
  fields?: NotionPropertyErrors;
};

export type ClipTarget = { id: number; url: string };

export type ClipLoadFailure = NotionError | { kind: "target-lost" };

export type ClipView =
  | { screen: "list" }
  | { screen: "loading"; form: NotionForm }
  | {
      screen: "load-error";
      form: NotionForm;
      error: NotionError;
    }
  | { screen: "target-lost"; form: NotionForm }
  | EditingClip
  | {
      screen: "saved";
      form: NotionForm;
      page: NotionCreatedPage;
      truncated: boolean;
    };

export function picksTargetAgain(view: ClipView): boolean {
  return (
    view.screen === "target-lost" ||
    (view.screen === "load-error" && view.error.kind === "tab-changed")
  );
}

export function clipTarget(view: ClipView): ClipTarget | null {
  if (view.screen !== "editing") {
    return null;
  }
  const { id, url } = view.draft.tab;
  return id !== undefined && url ? { id, url } : null;
}

export function couldBeSchemaChange(error: NotionError): boolean {
  return (
    error.kind === "unavailable-destination" ||
    (error.kind === "validation" &&
      Boolean(error.propertyId || error.code === "validation_error"))
  );
}

export function selectedForm(view: ClipView): NotionForm | undefined {
  switch (view.screen) {
    case "list":
      return undefined;
    case "editing":
      return view.draft.form;
    default:
      return view.form;
  }
}

export function currentForm({
  local,
  formId,
}: {
  local: LocalClipState;
  formId: string | undefined;
}): NotionForm | undefined {
  return local.status === "ready"
    ? local.forms.find(({ id }) => id === formId)
    : undefined;
}

export function sameConnection(
  expected: Extract<LocalClipState, { status: "ready" }>,
  revision: number,
  token: string
): boolean {
  return expected.connectionRevision === revision && expected.token === token;
}

export function preserveUnknownOutcome(
  error: NotionError,
  previous?: NotionError
): NotionError {
  return error.kind === "stale-connection" && previous ? previous : error;
}

export function editingClipAfterFailure(
  view: EditingClip,
  draft: NotionClipDraft,
  error: NotionError
): EditingClip {
  return {
    draft,
    error,
    initialInput:
      draft === view.draft
        ? view.initialInput
        : updateNotionClipSchema(
            { ...view.draft, input: view.initialInput },
            draft.form,
            draft.schema
          ).input,
    screen: "editing",
  };
}

export function clipFieldErrors(
  draft: NotionClipDraft
): NotionPropertyErrors | undefined {
  const fields = validateNotionPropertyInput(
    draft.input,
    draft.schema.properties,
    true,
    draft.form.fieldSettings
  );
  return fields.title ||
    fields.url ||
    fields.cover ||
    fields.properties.size > 0
    ? fields
    : undefined;
}
