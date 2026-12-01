import { Result } from "@praha/byethrow";
import { useCallback, useEffect, useRef, useState } from "react";
import type { PaneSurface } from "@/popup/panes";
import {
  canUseNotionUrlColumn,
  createNotionClipDraft,
  type NotionClipDraft,
  needsNotionArticleMetadata,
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
import { useNotionDestinations } from "@/popup/panes/notion/useNotionDestinations";
import type { PopupRuntime } from "@/popup/runtime";
import type {
  NotionCreatedPage,
  NotionCreatePageInput,
  NotionError,
  NotionForm,
} from "@/schemas/notion";

import { notionDestinationId } from "@/utils/notion_destination";

export type LocalClipState =
  | { status: "loading" | "error" }
  | {
      status: "ready";
      token: string;
      forms: NotionForm[];
      connectionRevision: number;
    };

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
    }
  | EditingClip
  | { screen: "saved"; form: NotionForm; page: NotionCreatedPage };

type TokenGuard = () => Promise<
  Result.Result<string, "storage" | "token-missing">
>;

function useLocalClipState(runtime: PopupRuntime) {
  const [local, setLocal] = useState<LocalClipState>({ status: "loading" });
  const readCounter = useRef(0);
  const connectionRevision = useRef(0);
  const reload = useCallback(async (): Promise<LocalClipState> => {
    readCounter.current += 1;
    const id = readCounter.current;
    const revision = connectionRevision.current;
    const result = await loadNotionLocalState(runtime);
    const next: LocalClipState =
      result.status === "ready" && result.forms && result.token !== null
        ? {
            connectionRevision: revision,
            forms: result.forms,
            status: "ready",
            token: result.token,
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
      if (area !== "local") {
        return;
      }
      if (Object.hasOwn(changed, "notionApiToken")) {
        connectionRevision.current += 1;
        setLocal({ status: "loading" });
        reload();
      } else if (Object.hasOwn(changed, "notionForms")) {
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
  return { connectionRevision, local, reload, retryLocal };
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
  } else if (error.kind === "stale-form" || error.kind === "stale-connection") {
    await reload();
  } else if (couldBeSchemaChange(error)) {
    const schema = await readNotionClipSchema(runtime, draft.form);
    if (Result.isSuccess(schema)) {
      return updateNotionClipSchema(draft, draft.form, schema.value);
    }
  }
  return draft;
}

function sameConnection(
  expected: Extract<LocalClipState, { status: "ready" }>,
  revision: number,
  token: string
): boolean {
  return expected.connectionRevision === revision && expected.token === token;
}

function preserveUnknownOutcome(
  error: NotionError,
  previous?: NotionError
): NotionError {
  return error.kind === "stale-connection" && previous ? previous : error;
}

function editingClipAfterFailure(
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

async function loadClipDraft(
  runtime: PopupRuntime,
  surface: PaneSurface,
  form: NotionForm,
  isCurrent: () => boolean
): Promise<Result.Result<NotionClipDraft, NotionError> | undefined> {
  const pendingSchema = readNotionClipSchema(runtime, form);
  const tab = await readNotionTab(runtime, surface);
  if (!isCurrent()) {
    return undefined;
  }
  if (tab.navigating) {
    return Result.fail({ kind: "tab-changed" });
  }
  const watch =
    tab.id === undefined ? undefined : runtime.watchNotionTab(tab.id);
  try {
    const schema = await pendingSchema;
    if (!isCurrent()) {
      return undefined;
    }
    if (watch?.changed()) {
      return Result.fail({ kind: "tab-changed" });
    }
    if (Result.isFailure(schema)) {
      return schema;
    }
    const article =
      tab.id !== undefined && tab.url && needsNotionArticleMetadata(form)
        ? await runtime.readNotionArticle({
            id: tab.id,
            includeCover: Boolean(form.coverSource),
            url: tab.url,
          })
        : undefined;
    if (
      watch?.changed() ||
      (article && Result.isFailure(article) && article.error === "tab-changed")
    ) {
      return Result.fail({ kind: "tab-changed" });
    }
    const metadata =
      article && Result.isSuccess(article) ? article.value : undefined;
    return Result.succeed(
      createNotionClipDraft(form, schema.value, tab, metadata)
    );
  } finally {
    watch?.stop();
  }
}

async function resolveClipSave(
  result: Result.Result<NotionCreatedPage, NotionError>,
  view: EditingClip,
  recoverSchema: (error: NotionError) => Promise<NotionClipDraft>,
  recoveryError?: NotionError
): Promise<ClipView> {
  if (Result.isSuccess(result)) {
    return { form: view.draft.form, page: result.value, screen: "saved" };
  }
  const { error } = result;
  const draft = await recoverSchema(error);
  return editingClipAfterFailure(
    view,
    draft,
    preserveUnknownOutcome(error, recoveryError)
  );
}

function clipFieldErrors(
  draft: NotionClipDraft
): NotionPropertyErrors | undefined {
  const fields = validateNotionPropertyInput(
    draft.input,
    draft.schema.properties,
    true
  );
  return fields.title ||
    fields.url ||
    fields.cover ||
    fields.properties.size > 0
    ? fields
    : undefined;
}

async function omitUnavailableCover(
  runtime: PopupRuntime,
  view: EditingClip
): Promise<EditingClip | undefined> {
  const { draft } = view;
  const { coverUrl } = draft.input;
  const { id, url } = draft.tab;
  if (
    !coverUrl ||
    coverUrl === view.initialInput.coverUrl ||
    (id !== undefined &&
      url &&
      (await runtime.checkNotionCover(coverUrl, { id, url })))
  ) {
    return undefined;
  }
  return {
    ...view,
    draft: {
      ...draft,
      coverMissing: "unavailable",
      input: { ...draft.input, coverUrl: undefined },
    },
    fields: undefined,
  };
}

export function useNotionClip(
  runtime: PopupRuntime,
  surface: PaneSurface,
  guardToken: TokenGuard
) {
  const { connectionRevision, local, reload, retryLocal } =
    useLocalClipState(runtime);
  const [view, setView] = useState<ClipView>({ screen: "list" });
  const [returnFocus, setReturnFocus] = useState<{ id: string } | null>(null);
  const serial = useRef(0);
  const busy = useRef<boolean>(false);
  const form = selectedForm(view);
  const destinations = useNotionDestinations(
    runtime,
    local.status === "ready" ? local.forms : null,
    local.status === "ready" ? local.token : null
  );
  const destination = form
    ? destinations.options?.get(notionDestinationId(form))
    : undefined;
  const destinationLoading = local.status === "loading" || destinations.loading;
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
    async (selected: NotionForm) => {
      if (busy.current) {
        return;
      }
      serial.current += 1;
      const request = serial.current;
      setView({ form: selected, screen: "loading" });
      const isCurrent = () => request === serial.current;
      const result = await loadClipDraft(runtime, surface, selected, isCurrent);
      if (!(isCurrent() && result)) {
        return;
      }
      if (Result.isFailure(result)) {
        const { error } = result;
        setView({ error, form: selected, screen: "load-error" });
        if (error.kind === "token-missing") {
          guardToken();
        }
        return;
      }
      const draft = result.value;
      setView({ draft, initialInput: draft.input, screen: "editing" });
    },
    [guardToken, runtime, surface]
  );

  const retrySelection = useCallback(() => {
    if (view.screen === "load-error") {
      loadSelection(latest ?? view.form);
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

  const saveConnection =
    !stale &&
    destination &&
    local.status === "ready" &&
    (view.screen !== "editing" || canUseNotionUrlColumn(view.draft))
      ? { ...local, connectionId: destination.connectionId }
      : undefined;
  const recoveryError =
    view.screen === "editing" && view.error?.kind === "unknown-outcome"
      ? view.error
      : undefined;
  const submit = useCallback(async () => {
    if (busy.current || view.screen !== "editing" || !saveConnection) {
      return;
    }
    const { draft } = view;
    const fields = clipFieldErrors(draft);
    if (fields) {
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
      const [token, withoutCover] = await Promise.all([
        guardToken(),
        omitUnavailableCover(runtime, view),
      ]);
      if (request !== serial.current) {
        return;
      }
      if (Result.isFailure(token)) {
        setView({ ...view, error: recoveryError ?? { kind: token.error } });
        return;
      }
      if (
        !sameConnection(saveConnection, connectionRevision.current, token.value)
      ) {
        setView(view);
        await reload();
        return;
      }
      if (withoutCover) {
        setView(withoutCover);
        return;
      }
      const result = await sendNotionRequest(runtime, {
        ...draft.input,
        action: "notionCreatePage",
        connectionId: saveConnection.connectionId,
        formId: draft.form.id,
        revision: draft.form.revision,
        titlePropertyId: draft.schema.properties.find(
          ({ type }) => type === "title"
        )?.id,
      });
      if (request !== serial.current) {
        return;
      }
      const next = await resolveClipSave(
        result,
        view,
        (error) =>
          restoreSchemaAfterFailure(runtime, draft, error, guardToken, reload),
        recoveryError
      );
      if (request === serial.current) {
        setView(next);
      }
    } finally {
      busy.current = false;
    }
  }, [
    connectionRevision,
    guardToken,
    recoveryError,
    reload,
    runtime,
    saveConnection,
    view,
  ]);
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
    canSave: Boolean(saveConnection),
    changeInput,
    destination,
    destinationLoading,
    destinations,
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
