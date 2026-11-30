import { Result } from "@praha/byethrow";
import { useCallback, useEffect, useRef, useState } from "react";
import type { PaneSurface } from "@/popup/panes";
import {
  canUseNotionUrlColumn,
  createNotionClipDraft,
  type NotionClipDraft,
  type NotionTabInput,
  readNotionClipSchema,
  readNotionTab,
  updateNotionClipSchema,
} from "@/popup/panes/notion/notionClipInput";
import { loadNotionLocalState } from "@/popup/panes/notion/notionLocalState";
import {
  type NotionPropertyErrors,
  sameNotionInput,
  validateNotionPropertyInput,
} from "@/popup/panes/notion/notionPropertyValues";
import { sendNotionRequest } from "@/popup/panes/notion/notionRuntime";
import type { PopupRuntime } from "@/popup/runtime";
import type {
  NotionCreatedPage,
  NotionCreatePageInput,
  NotionError,
  NotionForm,
} from "@/schemas/notion";

export type LocalClipState =
  | { status: "loading" | "error" }
  | { status: "ready"; hasToken: boolean; forms: NotionForm[] };

export type EditingClip = {
  screen: "editing";
  draft: NotionClipDraft;
  initialInput: NotionCreatePageInput;
  busy?: { kind: "save" | "refresh"; startedAt: number };
  error?: NotionError;
  fields?: NotionPropertyErrors;
};

type ClipView =
  | { screen: "list" }
  | { screen: "loading"; form: NotionForm }
  | {
      screen: "load-error";
      form: NotionForm;
      error: NotionError;
      tab: NotionTabInput;
    }
  | EditingClip
  | { screen: "saved"; form: NotionForm; page: NotionCreatedPage };

type TokenGuard = () => Promise<"storage" | "token-missing" | undefined>;

function useLocalClipState(runtime: PopupRuntime) {
  const [local, setLocal] = useState<LocalClipState>({ status: "loading" });
  const readCounter = useRef(0);
  const reload = useCallback(async (): Promise<LocalClipState> => {
    readCounter.current += 1;
    const id = readCounter.current;
    const result = await loadNotionLocalState(runtime);
    const next: LocalClipState =
      result.status === "ready" && result.forms && result.token !== null
        ? {
            forms: result.forms,
            hasToken: Boolean(result.token),
            status: "ready",
          }
        : { status: "error" };
    if (id === readCounter.current) {
      setLocal(next);
    }
    return next;
  }, [runtime]);

  useEffect(() => {
    reload();
    const changes =
      runtime.isExtensionPage && typeof chrome !== "undefined"
        ? chrome.storage?.onChanged
        : undefined;
    const handleChange = (
      changed: Record<string, chrome.storage.StorageChange>,
      area: string
    ) => {
      if (
        area === "local" &&
        (Object.hasOwn(changed, "notionForms") ||
          Object.hasOwn(changed, "notionApiToken"))
      ) {
        reload();
      }
    };
    changes?.addListener(handleChange);
    return () => {
      readCounter.current += 1;
      changes?.removeListener?.(handleChange);
    };
  }, [reload, runtime.isExtensionPage]);

  const retryLocal = useCallback(() => {
    setLocal({ status: "loading" });
    reload();
  }, [reload]);
  return { local, reload, retryLocal };
}

function couldBeSchemaChange(error: NotionError): boolean {
  return (
    error.kind === "unavailable-destination" ||
    (error.kind === "validation" &&
      Boolean(error.propertyId || error.code === "validation_error"))
  );
}

function selectedForm(view: ClipView): NotionForm | undefined {
  switch (view.screen) {
    case "list":
      return undefined;
    case "editing":
      return view.draft.form;
    default:
      return view.form;
  }
}

function currentForm({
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

async function restoreSchemaAfterFailure(
  runtime: PopupRuntime,
  draft: NotionClipDraft,
  error: NotionError,
  guardToken: TokenGuard,
  reload: () => Promise<LocalClipState>
): Promise<NotionClipDraft> {
  if (error.kind === "token-missing") {
    await guardToken();
  } else if (error.kind === "stale-form") {
    await reload();
  } else if (couldBeSchemaChange(error)) {
    const schema = await readNotionClipSchema(runtime, draft.form);
    if (Result.isSuccess(schema)) {
      return updateNotionClipSchema(draft, draft.form, schema.value);
    }
  }
  return draft;
}

export function useNotionClip(
  runtime: PopupRuntime,
  surface: PaneSurface,
  guardToken: TokenGuard
) {
  const { local, reload, retryLocal } = useLocalClipState(runtime);
  const [view, setView] = useState<ClipView>({ screen: "list" });
  const [returnFocus, setReturnFocus] = useState<{ id: string } | null>(null);
  const serial = useRef(0);
  const busy = useRef<boolean>(false);
  const form = selectedForm(view);
  const latest = currentForm({ formId: form?.id, local });
  const stale = Boolean(
    form && local.status === "ready" && latest?.revision !== form.revision
  );

  useEffect(
    () => () => {
      serial.current += 1;
    },
    []
  );

  const back = useCallback(() => {
    if (busy.current) {
      return;
    }
    serial.current += 1;
    if (form) {
      setReturnFocus({ id: form.id });
    }
    setView({ screen: "list" });
  }, [form]);

  const loadSelection = useCallback(
    async (selected: NotionForm, initialTab?: NotionTabInput) => {
      if (busy.current) {
        return;
      }
      serial.current += 1;
      const request = serial.current;
      setView({ form: selected, screen: "loading" });
      const tabInput = initialTab ?? readNotionTab(runtime, surface);
      const [schema, tab] = await Promise.all([
        readNotionClipSchema(runtime, selected),
        tabInput,
      ]);
      if (request !== serial.current) {
        return;
      }
      if (Result.isSuccess(schema)) {
        const draft = createNotionClipDraft(selected, schema.value, tab);
        setView({ draft, initialInput: draft.input, screen: "editing" });
        return;
      }
      setView({
        error: schema.error,
        form: selected,
        screen: "load-error",
        tab,
      });
      if (schema.error.kind === "token-missing") {
        guardToken();
      }
    },
    [guardToken, runtime, surface]
  );

  const retrySelection = useCallback(() => {
    if (view.screen === "load-error") {
      loadSelection(latest ?? view.form, view.tab);
    }
  }, [latest, loadSelection, view]);

  const changeInput = useCallback((input: NotionCreatePageInput) => {
    if (busy.current) {
      return;
    }
    setView((current) => {
      if (current.screen !== "editing") {
        return current;
      }
      return {
        ...current,
        draft: { ...current.draft, input },
        fields: current.fields
          ? validateNotionPropertyInput(
              input,
              current.draft.schema.properties,
              true
            )
          : undefined,
      };
    });
  }, []);

  const refreshForm = useCallback(async () => {
    if (
      busy.current ||
      view.screen !== "editing" ||
      view.error?.kind === "unknown-outcome"
    ) {
      return;
    }
    const { draft } = view;
    const request = serial.current;
    busy.current = true;
    setView({
      ...view,
      busy: { kind: "refresh", startedAt: performance.now() },
    });
    try {
      const stored = await reload();
      if (request !== serial.current) {
        return;
      }
      const selected = currentForm({ formId: draft.form.id, local: stored });
      if (!selected) {
        const error: NotionError = {
          kind: stored.status === "error" ? "storage" : "stale-form",
        };
        setView({ ...view, draft, error });
        return;
      }
      const schema = await readNotionClipSchema(runtime, selected);
      if (request !== serial.current) {
        return;
      }
      if (Result.isFailure(schema)) {
        setView({ ...view, draft, error: schema.error });
        if (schema.error.kind === "token-missing") {
          guardToken();
        }
        return;
      }
      setView({
        draft: updateNotionClipSchema(draft, selected, schema.value),
        initialInput: updateNotionClipSchema(
          { ...draft, input: view.initialInput },
          selected,
          schema.value
        ).input,
        screen: "editing",
      });
    } finally {
      busy.current = false;
    }
  }, [guardToken, reload, runtime, view]);

  const canSave = !stale && local.status === "ready";
  const recoveryError =
    view.screen === "editing" && view.error?.kind === "unknown-outcome"
      ? view.error
      : undefined;
  const submit = useCallback(async () => {
    if (
      busy.current ||
      view.screen !== "editing" ||
      !canSave ||
      !canUseNotionUrlColumn(view.draft)
    ) {
      return;
    }
    const { draft } = view;
    const fields = validateNotionPropertyInput(
      draft.input,
      draft.schema.properties,
      true
    );
    if (fields.title || fields.url || fields.properties.size > 0) {
      setView({ ...view, fields });
      return;
    }
    busy.current = true;
    const request = serial.current;
    setView({
      ...view,
      busy: { kind: "save", startedAt: performance.now() },
    });
    try {
      const tokenIssue = await guardToken();
      if (request !== serial.current) {
        return;
      }
      if (tokenIssue) {
        setView({ ...view, error: recoveryError ?? { kind: tokenIssue } });
        return;
      }
      const result = await sendNotionRequest(runtime, {
        ...draft.input,
        action: "notionCreatePage",
        formId: draft.form.id,
        revision: draft.form.revision,
      });
      if (request !== serial.current) {
        return;
      }
      if (Result.isSuccess(result)) {
        setView({ form: draft.form, page: result.value, screen: "saved" });
        return;
      }
      const { error } = result;
      const current = await restoreSchemaAfterFailure(
        runtime,
        draft,
        error,
        guardToken,
        reload
      );
      if (request !== serial.current) {
        return;
      }
      setView({
        draft: current,
        error,
        initialInput:
          current === draft
            ? view.initialInput
            : updateNotionClipSchema(
                { ...draft, input: view.initialInput },
                current.form,
                current.schema
              ).input,
        screen: "editing",
      });
    } finally {
      busy.current = false;
    }
  }, [canSave, guardToken, recoveryError, reload, runtime, view]);
  const save = useCallback(() => {
    if (!recoveryError) {
      return submit();
    }
  }, [recoveryError, submit]);
  const retrySave = useCallback(() => {
    if (surface === "options" && recoveryError) {
      return submit();
    }
  }, [recoveryError, submit, surface]);

  return {
    back,
    changeInput,
    dirty:
      view.screen === "editing" &&
      !sameNotionInput(view.initialInput, view.draft.input),
    form,
    latest,
    loadSelection,
    local,
    refreshForm,
    retryLocal,
    retrySave,
    retrySelection,
    returnFocus,
    save,
    stale,
    view,
  };
}
