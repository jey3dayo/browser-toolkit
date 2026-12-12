import {
  type NotionClipDraft,
  type NotionTabInput,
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
  NotionExistingPage,
  NotionExistingPages,
  NotionForm,
  NotionOverwritePageResult,
  NotionSiteForm,
} from "@/schemas/notion";
import { isNotionRateLimit } from "@/utils/notion_rate_limit";

export type LocalClipState =
  | { status: "loading" | "error" }
  | {
      status: "ready";
      token: string;
      forms: NotionForm[];
      lastFormId: string | undefined;
      siteForms: NotionSiteForm[];
      connectionRevision: number;
    };

export type EditingClip = {
  screen: "editing";
  draft: NotionClipDraft;
  initialInput: NotionCreatePageInput;
  busy?: { kind: "save" | "refresh"; startedAt: number };
  error?: NotionError;
  existing?: NotionExistingPages;
  fields?: NotionPropertyErrors & { submitted?: true };
  rejection?: NotionError;
};

export type ClipTarget = { id: number; url: string };

export type ClipLoadFailure = {
  error: NotionError | { kind: "target-lost" };
  target?: ClipTarget;
};

export type ClipOverwrite = {
  bodyKept: boolean;
  update: NotionOverwritePageResult["update"];
};

export type ClipView =
  | { screen: "list" }
  | { screen: "loading"; form: NotionForm; resumed: boolean }
  | {
      screen: "load-error";
      form: NotionForm;
      error: NotionError;
      target?: ClipTarget;
    }
  | { screen: "target-lost"; form: NotionForm }
  | EditingClip
  | {
      screen: "saved";
      form: NotionForm;
      overwritten?: ClipOverwrite;
      page: NotionCreatedPage;
      truncated: boolean;
    };

export function picksTargetAgain(view: ClipView): boolean {
  return (
    view.screen === "target-lost" ||
    (view.screen === "load-error" && view.error.kind === "tab-changed")
  );
}

export function overwriteTarget(
  view: ClipView
): NotionExistingPage | undefined {
  return view.screen === "editing" ? view.existing?.existing[0] : undefined;
}

export function awaitsRememberedTarget(view: ClipView): boolean {
  return (
    view.screen === "target-lost" || (view.screen === "loading" && view.resumed)
  );
}

export function tabTarget({ id, url }: NotionTabInput): ClipTarget | undefined {
  return id !== undefined && url ? { id, url } : undefined;
}

export function clipTarget(view: ClipView): ClipTarget | undefined {
  if (view.screen === "editing") {
    return tabTarget(view.draft.tab);
  }
  return view.screen === "load-error" ? view.target : undefined;
}

export function clipViewAfterLoadFailure(
  form: NotionForm,
  { error, target }: ClipLoadFailure,
  resumed: boolean
): ClipView {
  if (error.kind !== "target-lost") {
    return { error, form, screen: "load-error", target };
  }
  return resumed
    ? { form, screen: "target-lost" }
    : { error: { kind: "tab-changed" }, form, screen: "load-error", target };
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

function refusedBeforeWriting(error: NotionError): boolean {
  return (
    isNotionRateLimit(error) ||
    error.kind === "network" ||
    error.kind === "invalid-response"
  );
}

export type ClipFailure = { error: NotionError; rejection?: NotionError };

export function preserveUnknownOutcome(
  error: NotionError,
  previous?: NotionError
): ClipFailure {
  if (!previous) {
    return { error };
  }
  if (error.kind === "stale-connection" || error.kind === "stale-form") {
    return { error: previous };
  }
  return refusedBeforeWriting(error)
    ? { error: previous, rejection: error }
    : { error };
}

export function editingClipAfterFailure(
  view: EditingClip,
  draft: NotionClipDraft,
  { error, rejection }: ClipFailure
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
    ...(rejection && { rejection }),
    screen: "editing",
  };
}

export function clipFieldErrors(draft: NotionClipDraft): EditingClip["fields"] {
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
    ? { ...fields, submitted: true }
    : undefined;
}

export function clipPageUrl(view: ClipView): string | null | undefined {
  return view.screen === "editing" ? (view.draft.tab.url ?? null) : undefined;
}
