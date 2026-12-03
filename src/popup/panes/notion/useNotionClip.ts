import { Result } from "@praha/byethrow";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PaneSurface } from "@/popup/panes";
import { visibleChipForms } from "@/popup/panes/notion/notionChipForms";
import {
  canUseNotionUrlColumn,
  createNotionClipDraft,
  type NotionClipDraft,
  type NotionTabInput,
  needsNotionArticleMetadata,
  notionImageSources,
  readNotionClipSchema,
  readNotionTab,
  updateNotionClipSchema,
} from "@/popup/panes/notion/notionClipInput";
import {
  type ClipLoadFailure,
  type ClipTarget,
  type ClipView,
  clipFieldErrors,
  clipTarget,
  clipViewAfterLoadFailure,
  couldBeSchemaChange,
  currentForm,
  type EditingClip,
  editingClipAfterFailure,
  type LocalClipState,
  picksTargetAgain,
  preserveUnknownOutcome,
  sameConnection,
  selectedForm,
  tabTarget,
} from "@/popup/panes/notion/notionClipState";
import {
  directClipForm,
  directClipStep,
} from "@/popup/panes/notion/notionDirectClip";
import { loadNotionLocalState } from "@/popup/panes/notion/notionLocalState";
import {
  sameNotionInput,
  validateNotionPropertyInput,
  withCreatedOption,
} from "@/popup/panes/notion/notionPropertyValues";
import { sendNotionRequest } from "@/popup/panes/notion/notionRuntime";
import {
  type ClipSite,
  NO_FORMS,
  useNotionClipChoices,
} from "@/popup/panes/notion/useNotionClipChoices";
import { useNotionClipContent } from "@/popup/panes/notion/useNotionClipContent";
import { useNotionClipDestinations } from "@/popup/panes/notion/useNotionClipDestinations";
import { useNotionFormComparisons } from "@/popup/panes/notion/useNotionFormComparisons";
import type { PopupRuntime } from "@/popup/runtime";
import type {
  NotionCreatePageInput,
  NotionCreatePageResult,
  NotionError,
  NotionForm,
  NotionProperty,
} from "@/schemas/notion";
import { notionDestinationId } from "@/utils/notion_destination";
import { notionSiteHost } from "@/utils/notion_site_forms";

export type {
  EditingClip,
  LocalClipState,
} from "@/popup/panes/notion/notionClipState";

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
            lastFormId: result.lastFormId,
            siteForms: result.siteForms,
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
    const schema = await readNotionClipSchema(runtime, draft.form, true);
    if (Result.isSuccess(schema)) {
      return updateNotionClipSchema(draft, draft.form, schema.value);
    }
  }
  return draft;
}

type NotionTabWatch = ReturnType<PopupRuntime["watchNotionTab"]>;

type NotionArticleRead = Awaited<ReturnType<PopupRuntime["readNotionArticle"]>>;

type PageSnapshot = {
  article: NotionArticleRead | undefined;
  tab: NotionTabInput;
};

async function readNotionArticleFor(
  runtime: PopupRuntime,
  form: NotionForm,
  tab: NotionTabInput,
  watch: NotionTabWatch | undefined
): Promise<NotionArticleRead | undefined> {
  if (tab.id === undefined || !tab.url || !needsNotionArticleMetadata(form)) {
    return undefined;
  }
  const reading = runtime.readNotionArticle({
    id: tab.id,
    imageSources: notionImageSources(form),
    url: tab.url,
  });
  if (!watch) {
    return reading;
  }
  return await Promise.race([
    reading,
    watch.expired().then((): NotionArticleRead => Result.fail("unavailable")),
  ]);
}

function articleTabChanged(article: NotionArticleRead | undefined) {
  return Boolean(
    article && Result.isFailure(article) && article.error === "tab-changed"
  );
}

async function rereadPageAfterReload(
  runtime: PopupRuntime,
  surface: PaneSurface,
  form: NotionForm,
  clipTabId: number | null,
  first: NotionTabInput,
  watch: NotionTabWatch
): Promise<Result.Result<PageSnapshot, NotionError>> {
  await watch.settled();
  const reloadsBefore = watch.reloads();
  const article = await readNotionArticleFor(runtime, form, first, watch);
  const tab = await readNotionTab(runtime, surface, clipTabId);
  if (
    watch.reloads() > reloadsBefore ||
    watch.changed() ||
    articleTabChanged(article) ||
    tab.navigating ||
    tab.reloading ||
    tab.id !== first.id ||
    tab.url !== first.url
  ) {
    return Result.fail({ kind: "tab-changed" });
  }
  return Result.succeed({ article, tab });
}

async function readPageSnapshot(
  runtime: PopupRuntime,
  surface: PaneSurface,
  form: NotionForm,
  clipTabId: number | null,
  tab: NotionTabInput,
  watch: NotionTabWatch | undefined
): Promise<Result.Result<PageSnapshot, NotionError>> {
  await watch?.settled();
  const article = await readNotionArticleFor(runtime, form, tab, watch);
  if (watch?.changed() || articleTabChanged(article)) {
    return Result.fail({ kind: "tab-changed" });
  }
  if (watch && (tab.loading || watch.reloads() > 0)) {
    return rereadPageAfterReload(runtime, surface, form, clipTabId, tab, watch);
  }
  return Result.succeed({ article, tab });
}

async function draftFromTab(
  runtime: PopupRuntime,
  surface: PaneSurface,
  form: NotionForm,
  tabId: number | null,
  isCurrent: () => boolean,
  tab: NotionTabInput,
  pendingSchema: ReturnType<typeof readNotionClipSchema>
): Promise<Result.Result<NotionClipDraft, NotionError> | undefined> {
  if (tab.navigating) {
    return Result.fail({ kind: "tab-changed" });
  }
  const watch =
    tab.id !== undefined && tab.url
      ? runtime.watchNotionTab({ id: tab.id, url: tab.url })
      : undefined;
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
    const snapshot = await readPageSnapshot(
      runtime,
      surface,
      form,
      tabId,
      tab,
      watch
    );
    if (!isCurrent()) {
      return undefined;
    }
    if (Result.isFailure(snapshot)) {
      return snapshot;
    }
    const { article } = snapshot.value;
    const metadata =
      article && Result.isSuccess(article) ? article.value : undefined;
    return Result.succeed(
      createNotionClipDraft(form, schema.value, snapshot.value.tab, metadata)
    );
  } finally {
    watch?.stop();
  }
}

async function loadClipDraft(
  runtime: PopupRuntime,
  surface: PaneSurface,
  form: NotionForm,
  clipTabId: number | null,
  isCurrent: () => boolean,
  expected?: ClipTarget
): Promise<Result.Result<NotionClipDraft, ClipLoadFailure> | undefined> {
  const pendingSchema = readNotionClipSchema(runtime, form);
  const tabId = expected?.id ?? clipTabId;
  const tab = await readNotionTab(runtime, surface, tabId);
  if (!isCurrent()) {
    return undefined;
  }
  if (expected && !(tab.id === expected.id && tab.url === expected.url)) {
    return Result.fail({ error: { kind: "target-lost" }, target: expected });
  }
  const target = expected ?? tabTarget(tab);
  const draft = await draftFromTab(
    runtime,
    surface,
    form,
    tabId,
    isCurrent,
    tab,
    pendingSchema
  );
  return draft && Result.isFailure(draft)
    ? Result.fail({ error: draft.error, target })
    : draft;
}

async function resolveClipSave(
  result: Result.Result<NotionCreatePageResult, NotionError>,
  view: EditingClip,
  truncated: boolean,
  recoverSchema: (error: NotionError) => Promise<NotionClipDraft>,
  recoveryError?: NotionError
): Promise<ClipView> {
  if (Result.isSuccess(result)) {
    if ("existing" in result.value) {
      return {
        draft: view.draft,
        existing: result.value,
        initialInput: view.initialInput,
        screen: "editing",
      };
    }
    return {
      form: view.draft.form,
      page: result.value,
      screen: "saved",
      truncated,
    };
  }
  const { error } = result;
  const draft = await recoverSchema(error);
  return editingClipAfterFailure(
    view,
    draft,
    preserveUnknownOutcome(error, recoveryError)
  );
}

const MAX_SITE_REDECISIONS = 2;

function expectedTarget({
  decidedOn,
  held,
  pickAgain,
  remembered,
}: {
  decidedOn: ClipSite | undefined;
  held: ClipTarget | undefined;
  pickAgain: boolean;
  remembered: ClipTarget | undefined;
}): ClipTarget | undefined {
  if (remembered) {
    return remembered;
  }
  return pickAgain ? undefined : (held ?? decidedOn?.target);
}

function pageOfDecidedSite(
  result: Result.Result<NotionClipDraft, ClipLoadFailure>,
  decidedOn: ClipSite | undefined
): Result.Result<NotionClipDraft, ClipLoadFailure> {
  if (Result.isFailure(result) || !decidedOn) {
    return result;
  }
  const { tab } = result.value;
  return (notionSiteHost(tab.url) ?? null) === decidedOn.host
    ? result
    : Result.fail({ error: { kind: "tab-changed" }, target: tabTarget(tab) });
}

function pageMoved(failure: ClipLoadFailure): boolean {
  return (
    failure.error.kind === "target-lost" || failure.error.kind === "tab-changed"
  );
}

function connectionOf(local: LocalClipState): string | null {
  return local.status === "ready" ? local.token : null;
}

function useSiteRedecision({
  remembered,
  rereadSite,
  setDeciding,
  setView,
}: {
  remembered: React.RefObject<ClipTarget | undefined>;
  rereadSite: () => void;
  setDeciding: (deciding: boolean) => void;
  setView: (view: ClipView) => void;
}) {
  const count = useRef(0);
  const decided = useRef<boolean>(false);
  const start = useCallback(() => {
    setView({ screen: "list" });
    setDeciding(true);
    rereadSite();
  }, [rereadSite, setDeciding, setView]);
  const retryWithinLimit = useCallback((): boolean => {
    if (remembered.current || count.current >= MAX_SITE_REDECISIONS) {
      return false;
    }
    count.current += 1;
    start();
    return true;
  }, [remembered, start]);
  const redecide = useCallback(
    (failure: ClipLoadFailure, decidedOn: ClipSite | undefined): boolean =>
      Boolean(decidedOn) && pageMoved(failure) && retryWithinLimit(),
    [retryWithinLimit]
  );
  const redecideAfterNavigation = useCallback(
    (site: ClipSite | undefined): boolean =>
      Boolean(site?.navigating) && retryWithinLimit(),
    [retryWithinLimit]
  );
  const decideAgain = useCallback((): boolean => {
    if (!decided.current || remembered.current) {
      return false;
    }
    count.current = 0;
    decided.current = false;
    start();
    return true;
  }, [remembered, start]);
  const restart = useCallback(() => {
    count.current = 0;
    start();
  }, [start]);
  const markDecided = useCallback((decidedOn: ClipSite | undefined) => {
    decided.current = Boolean(decidedOn);
  }, []);
  return {
    decideAgain,
    markDecided,
    redecide,
    redecideAfterNavigation,
    restart,
  };
}

export function useNotionClip(
  runtime: PopupRuntime,
  surface: PaneSurface,
  guardToken: TokenGuard,
  direct = false,
  clipTabId: number | null = null,
  initialForm?: NotionForm,
  resumeTarget?: ClipTarget
) {
  const { connectionRevision, local, reload, retryLocal } =
    useLocalClipState(runtime);
  const [view, setView] = useState<ClipView>({ screen: "list" });
  const [returnFocus, setReturnFocus] = useState<{ id: string } | null>(null);
  const [deciding, setDeciding] = useState(direct);
  const [resolvesAll, setResolvesAll] = useState(!(direct || initialForm));
  const serial = useRef(0);
  const busy = useRef<boolean>(false);
  const remembered = useRef(resumeTarget);
  const {
    plan: contentPlan,
    reset: resetContent,
    view: contentState,
  } = useNotionClipContent(runtime, view, serial, busy);
  const form = selectedForm(view);
  const forms = local.status === "ready" ? local.forms : null;
  const {
    candidates,
    chipSeeds,
    chipsEnabled,
    chipForms,
    hostReady,
    rereadSite,
    resolved,
    site,
  } = useNotionClipChoices({
    clipTabId,
    deciding,
    direct,
    form,
    initialForm,
    local,
    resolvesAll,
    runtime,
    surface,
  });
  const {
    destinations: resolvedDestinations,
    resolution,
    retryResolution,
  } = useNotionClipDestinations(runtime, {
    candidates,
    chipForms,
    connection: connectionOf(local),
    forms,
    resolved,
    selected: form,
  });
  const reread = useCallback(() => {
    rereadSite();
    retryResolution();
  }, [rereadSite, retryResolution]);
  const {
    decideAgain,
    markDecided,
    redecide,
    redecideAfterNavigation,
    restart: restartDecision,
  } = useSiteRedecision({
    remembered,
    rereadSite: reread,
    setDeciding,
    setView,
  });
  const destinations = useMemo(
    () =>
      deciding
        ? { ...resolvedDestinations, refresh: restartDecision }
        : resolvedDestinations,
    [deciding, resolvedDestinations, restartDecision]
  );
  const { comparisons, failed: comparisonFailed } = useNotionFormComparisons(
    runtime,
    forms,
    destinations.options
  );
  const step = deciding
    ? directClipStep({
        candidates,
        comparisons,
        destinations,
        local,
        resolution,
        siteKnown: hostReady,
      })
    : undefined;
  const candidate =
    step === "clip"
      ? directClipForm(candidates, destinations.options, comparisons)
      : undefined;
  const chips = visibleChipForms({
    chips: chipSeeds,
    comparisons,
    enabled: chipsEnabled && hostReady,
    forms: forms ?? NO_FORMS,
    options: destinations.options,
    selected: form,
  });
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
    setResolvesAll(true);
    setView({ screen: "list" });
  }, [form]);

  const loadSelection = useCallback(
    async (
      selected: NotionForm,
      {
        decidedOn,
        held,
        pickAgain = false,
        quiet = false,
      }: {
        decidedOn?: ClipSite;
        held?: ClipTarget;
        pickAgain?: boolean;
        quiet?: boolean;
      } = {}
    ) => {
      if (busy.current) {
        return;
      }
      if (pickAgain) {
        remembered.current = undefined;
      }
      markDecided(decidedOn);
      const resumed = Boolean(remembered.current);
      serial.current += 1;
      const request = serial.current;
      resetContent(selected);
      setView({ form: selected, resumed, screen: "loading" });
      const isCurrent = () => request === serial.current;
      const loaded = await loadClipDraft(
        runtime,
        surface,
        selected,
        clipTabId,
        isCurrent,
        expectedTarget({
          decidedOn,
          held,
          pickAgain,
          remembered: remembered.current,
        })
      );
      if (!(isCurrent() && loaded)) {
        return;
      }
      const result = pageOfDecidedSite(loaded, decidedOn);
      if (Result.isFailure(result)) {
        if (redecide(result.error, decidedOn)) {
          return;
        }
        const failed = clipViewAfterLoadFailure(
          selected,
          result.error,
          resumed
        );
        setView(failed);
        if (
          failed.screen === "load-error" &&
          failed.error.kind === "token-missing" &&
          !quiet
        ) {
          guardToken();
        }
        return;
      }
      const draft = result.value;
      setView({ draft, initialInput: draft.input, screen: "editing" });
    },
    [clipTabId, guardToken, markDecided, redecide, runtime, surface]
  );

  useEffect(() => {
    if (step === "clip" && candidate) {
      setDeciding(false);
      loadSelection(candidate, { decidedOn: site, quiet: true });
    } else if (step === "choose") {
      if (redecideAfterNavigation(site)) {
        return;
      }
      setDeciding(false);
      setResolvesAll(true);
    }
  }, [candidate, loadSelection, redecideAfterNavigation, site, step]);

  const restart = useCallback(() => {
    if (form) {
      loadSelection(latest ?? form);
    }
  }, [form, latest, loadSelection]);

  const reselect = useCallback(() => {
    if (form && !decideAgain()) {
      loadSelection(latest ?? form, { pickAgain: true });
    }
  }, [decideAgain, form, latest, loadSelection]);

  const contentView = useMemo(
    () => ({ ...contentState, reselect }),
    [contentState, reselect]
  );

  const retrySelection = useCallback(() => {
    if (view.screen !== "load-error" && view.screen !== "target-lost") {
      return;
    }
    if (decideAgain()) {
      return;
    }
    const pickAgain = picksTargetAgain(view);
    loadSelection(latest ?? view.form, {
      held: clipTarget(view),
      pickAgain,
    });
  }, [decideAgain, latest, loadSelection, view]);

  const editTarget = useCallback(
    () => clipTarget(view) ?? remembered.current ?? null,
    [view]
  );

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
              true,
              current.draft.form.fieldSettings
            )
          : undefined,
      };
    });
  }, []);

  const createOption = useCallback(
    async (
      property: NotionProperty,
      name: string
    ): Promise<Result.Result<void, NotionError>> => {
      if (view.screen !== "editing") {
        return Result.fail({ kind: "invalid-request" });
      }
      const { form: target } = view.draft;
      const request = serial.current;
      const result = await sendNotionRequest(runtime, {
        action: "notionCreateOption",
        databaseId: target.databaseId,
        dataSourceId: target.dataSourceId,
        name,
        propertyId: property.id,
      });
      if (Result.isFailure(result)) {
        return Result.fail(result.error);
      }
      if (request !== serial.current) {
        return Result.succeed();
      }
      const { optionId, properties } = result.value;
      setView((current) => {
        if (
          current.screen !== "editing" ||
          current.draft.form.id !== target.id
        ) {
          return current;
        }
        const input = withCreatedOption(
          current.draft.input,
          property,
          optionId
        );
        const schema = { ...current.draft.schema, properties };
        return {
          ...current,
          draft: { ...current.draft, input, schema },
          fields: current.fields
            ? validateNotionPropertyInput(
                input,
                properties,
                true,
                current.draft.form.fieldSettings
              )
            : undefined,
        };
      });
      return Result.succeed();
    },
    [runtime, view]
  );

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
      const schema = await readNotionClipSchema(runtime, selected, true);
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
  const submit = useCallback(
    async (allowDuplicate = false) => {
      if (
        busy.current ||
        view.screen !== "editing" ||
        !saveConnection ||
        contentPlan.blocked
      ) {
        return;
      }
      const editing: EditingClip = { ...view, existing: undefined };
      const { draft } = editing;
      const { blocks } = contentPlan;
      const fields = clipFieldErrors(draft);
      if (fields) {
        setView({ ...editing, fields });
        return;
      }
      busy.current = true;
      const request = serial.current;
      setView({
        ...editing,
        busy: { kind: "save", startedAt: performance.now() },
      });
      try {
        const token = await guardToken();
        if (request !== serial.current) {
          return;
        }
        if (Result.isFailure(token)) {
          setView({
            ...editing,
            error: recoveryError ?? { kind: token.error },
          });
          return;
        }
        if (
          !sameConnection(
            saveConnection,
            connectionRevision.current,
            token.value
          )
        ) {
          setView(editing);
          await reload();
          return;
        }
        const result = await sendNotionRequest(runtime, {
          ...draft.input,
          ...(allowDuplicate && { allowDuplicate }),
          ...(blocks.length > 0 && { blocks }),
          action: "notionCreatePage",
          connectionId: saveConnection.connectionId,
          formId: draft.form.id,
          revision: draft.form.revision,
          ...(draft.tab.url && { sourceUrl: draft.tab.url }),
          titlePropertyId: draft.schema.properties.find(
            ({ type }) => type === "title"
          )?.id,
        });
        if (request !== serial.current) {
          return;
        }
        const next = await resolveClipSave(
          result,
          editing,
          contentPlan.truncated,
          (error) =>
            restoreSchemaAfterFailure(
              runtime,
              draft,
              error,
              guardToken,
              reload
            ),
          recoveryError
        );
        if (request === serial.current) {
          setView(next);
        }
      } finally {
        busy.current = false;
      }
    },
    [
      connectionRevision,
      contentPlan,
      guardToken,
      recoveryError,
      reload,
      runtime,
      saveConnection,
      view,
    ]
  );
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
  const hasExisting = view.screen === "editing" && Boolean(view.existing);
  const saveAsNew = useCallback(() => {
    if (hasExisting) {
      return submit(true);
    }
  }, [hasExisting, submit]);
  const dismissExisting = useCallback(() => {
    if (busy.current) {
      return;
    }
    setView((current) =>
      current.screen === "editing" && current.existing
        ? { ...current, existing: undefined }
        : current
    );
  }, []);

  return {
    back,
    canSave: Boolean(saveConnection),
    changeInput,
    chips,
    comparisonFailed,
    comparisons,
    content: contentView,
    createOption,
    deciding:
      deciding &&
      local.status === "ready" &&
      (step === "clip" || (step === "wait" && !destinations.error)),
    destination,
    destinationLoading,
    destinations,
    dirty:
      view.screen === "editing" &&
      !sameNotionInput(view.initialInput, view.draft.input),
    dismissExisting,
    editTarget,
    form,
    latest,
    loadSelection,
    local,
    refreshForm,
    reselect,
    restart,
    retryLocal,
    retrySave,
    retrySelection,
    returnFocus,
    save,
    saveAsNew,
    stale,
    view,
  };
}
