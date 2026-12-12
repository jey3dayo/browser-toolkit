import { Result } from "@praha/byethrow";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PaneSurface } from "@/popup/panes";
import { canUseNotionUrlColumn } from "@/popup/panes/notion/notionClipInput";
import { loadClipDraft } from "@/popup/panes/notion/notionClipLoad";
import {
  resolveClipOverwrite,
  resolveClipSave,
  restoreSchemaAfterFailure,
  type TokenGuard,
} from "@/popup/panes/notion/notionClipSave";
import {
  type ClipTarget,
  type ClipView,
  clipFieldErrors,
  clipPageUrl,
  clipTarget,
  clipViewAfterLoadFailure,
  currentForm,
  type EditingClip,
  overwriteTarget,
  picksTargetAgain,
  sameConnection,
  selectedForm,
} from "@/popup/panes/notion/notionClipState";
import {
  directClipStep,
  formsComparedWith,
  pendingDirectCandidate,
} from "@/popup/panes/notion/notionDirectClip";
import { sameNotionInput } from "@/popup/panes/notion/notionPropertyValues";
import { sendNotionRequest } from "@/popup/panes/notion/notionRuntime";
import { useLocalClipState } from "@/popup/panes/notion/useLocalClipState";
import { useNotionChips } from "@/popup/panes/notion/useNotionChips";
import { useNotionClipContent } from "@/popup/panes/notion/useNotionClipContent";
import { useNotionClipEdits } from "@/popup/panes/notion/useNotionClipEdits";
import { useNotionClipRefresh } from "@/popup/panes/notion/useNotionClipRefresh";
import {
  useNotionDestinationImages,
  withReadyDestinationIcon,
} from "@/popup/panes/notion/useNotionDestinationImages";
import { useNotionDestinations } from "@/popup/panes/notion/useNotionDestinations";
import { useNotionFormComparisons } from "@/popup/panes/notion/useNotionFormComparisons";
import type { PopupRuntime } from "@/popup/runtime";
import type { NotionError, NotionForm } from "@/schemas/notion";

import { notionDestinationId } from "@/utils/notion_destination";

export type {
  EditingClip,
  LocalClipState,
} from "@/popup/panes/notion/notionClipState";

function blockedSave(
  editing: EditingClip,
  recoveryError: NotionError | undefined,
  kind: NotionError["kind"]
): EditingClip {
  return { ...editing, error: recoveryError ?? { kind } };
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
  const candidate = pendingDirectCandidate(local, deciding);
  const judged = form ?? candidate ?? initialForm;
  const resolved = useMemo(
    () =>
      forms && judged && !resolvesAll
        ? formsComparedWith(forms, judged)
        : forms,
    [forms, judged, resolvesAll]
  );
  const destinations = useNotionDestinations(
    runtime,
    resolved,
    local.status === "ready" ? local.token : null
  );
  const { comparisons, failed: comparisonFailed } = useNotionFormComparisons(
    runtime,
    forms,
    destinations.options
  );
  const chipView = useNotionChips({
    baseComparisons: comparisons,
    baseOptions: destinations.options,
    clipUrl: clipPageUrl(view),
    deciding,
    direct,
    form,
    loading: view.screen === "loading",
    local,
    requested: resolved,
    resolvesAll,
    runtime,
    surface,
  });
  const step = deciding
    ? directClipStep({
        candidate,
        comparison: candidate && comparisons.get(candidate.id),
        destinations,
        local,
      })
    : undefined;
  const destination = form
    ? destinations.options?.get(notionDestinationId(form))
    : undefined;
  const { chips, options: chipOptions } = chipView;
  const showsDestinations = view.screen !== "list" && view.screen !== "saved";
  const iconSources = useMemo(() => {
    if (!showsDestinations) {
      return [];
    }
    const sources = chips.flatMap(
      (chip) => chipOptions?.get(notionDestinationId(chip)) ?? []
    );
    return destination ? [...sources, destination] : sources;
  }, [chipOptions, chips, destination, showsDestinations]);
  const readyIcons = useNotionDestinationImages(
    iconSources,
    form?.id,
    destinations.attempt
  );
  const displayOptions = useMemo(
    () =>
      chipOptions &&
      new Map(
        [...chipOptions].map(([id, option]) => [
          id,
          withReadyDestinationIcon(option, readyIcons),
        ])
      ),
    [chipOptions, readyIcons]
  );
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
        held,
        pickAgain = false,
        quiet = false,
      }: { held?: ClipTarget; pickAgain?: boolean; quiet?: boolean } = {}
    ) => {
      if (busy.current) {
        return;
      }
      if (pickAgain) {
        remembered.current = undefined;
      }
      const target = pickAgain ? undefined : (remembered.current ?? held);
      const resumed = Boolean(remembered.current);
      serial.current += 1;
      const request = serial.current;
      resetContent(selected);
      setView({ form: selected, resumed, screen: "loading" });
      const isCurrent = () => request === serial.current;
      const result = await loadClipDraft(
        runtime,
        surface,
        selected,
        clipTabId,
        isCurrent,
        target
      );
      if (!(isCurrent() && result)) {
        return;
      }
      if (Result.isFailure(result)) {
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
    [clipTabId, guardToken, runtime, surface]
  );

  useEffect(() => {
    if (step === "clip" && candidate) {
      setDeciding(false);
      loadSelection(candidate, { quiet: true });
    } else if (step === "choose") {
      setDeciding(false);
      setResolvesAll(true);
    }
  }, [candidate, loadSelection, step]);

  const restart = useCallback(() => {
    if (form) {
      loadSelection(latest ?? form);
    }
  }, [form, latest, loadSelection]);

  const reselect = useCallback(() => {
    if (form) {
      loadSelection(latest ?? form, { pickAgain: true });
    }
  }, [form, latest, loadSelection]);

  const contentView = useMemo(
    () => ({ ...contentState, reselect }),
    [contentState, reselect]
  );

  const retrySelection = useCallback(() => {
    if (view.screen === "load-error" || view.screen === "target-lost") {
      loadSelection(latest ?? view.form, {
        held: clipTarget(view),
        pickAgain: picksTargetAgain(view),
      });
    }
  }, [latest, loadSelection, view]);

  const editTarget = useCallback(
    () => clipTarget(view) ?? remembered.current ?? null,
    [view]
  );

  const { changeInput, createOption, dismissExisting } = useNotionClipEdits(
    runtime,
    view,
    setView,
    serial,
    busy
  );
  const refreshForm = useNotionClipRefresh({
    busy,
    guardToken,
    reload,
    runtime,
    serial,
    setView,
    view,
  });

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
    if (
      busy.current ||
      view.screen !== "editing" ||
      !saveConnection ||
      contentPlan.blocked
    ) {
      return;
    }
    const editing: EditingClip = {
      ...view,
      existing: undefined,
      rejection: undefined,
    };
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
        setView(blockedSave(editing, recoveryError, token.error));
        return;
      }
      if (
        !sameConnection(saveConnection, connectionRevision.current, token.value)
      ) {
        setView(blockedSave(editing, recoveryError, "stale-connection"));
        await reload();
        return;
      }
      const result = await sendNotionRequest(runtime, {
        ...draft.input,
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
    contentPlan,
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
  const overwrite = useCallback(async (): Promise<boolean> => {
    const target = overwriteTarget(view);
    if (
      busy.current ||
      view.screen !== "editing" ||
      !target ||
      !saveConnection ||
      contentPlan.blocked
    ) {
      return false;
    }
    const editing: EditingClip = {
      ...view,
      error: undefined,
      rejection: undefined,
    };
    const { draft } = editing;
    busy.current = true;
    const request = serial.current;
    setView({
      ...editing,
      busy: { kind: "save", startedAt: performance.now() },
    });
    try {
      const token = await guardToken();
      if (request !== serial.current) {
        return false;
      }
      if (Result.isFailure(token)) {
        setView(blockedSave(editing, recoveryError, token.error));
        return false;
      }
      if (
        !sameConnection(saveConnection, connectionRevision.current, token.value)
      ) {
        setView(blockedSave(editing, recoveryError, "stale-connection"));
        await reload();
        return false;
      }
      const result = await sendNotionRequest(runtime, {
        ...draft.input,
        action: "notionOverwritePage",
        connectionId: saveConnection.connectionId,
        formId: draft.form.id,
        pageId: target.pageId,
        revision: draft.form.revision,
        ...(draft.tab.url && { sourceUrl: draft.tab.url }),
        titlePropertyId: draft.schema.properties.find(
          ({ type }) => type === "title"
        )?.id,
      });
      if (request !== serial.current) {
        return false;
      }
      const next = await resolveClipOverwrite(
        result,
        editing,
        contentPlan.needsBody,
        (error) =>
          restoreSchemaAfterFailure(runtime, draft, error, guardToken, reload),
        recoveryError
      );
      if (request !== serial.current) {
        return false;
      }
      setView(next.view);
      return next.restarts;
    } finally {
      busy.current = false;
    }
  }, [
    connectionRevision,
    contentPlan,
    guardToken,
    recoveryError,
    reload,
    runtime,
    saveConnection,
    view,
  ]);

  return {
    back,
    canSave: Boolean(saveConnection),
    changeInput,
    chipView: { ...chipView, options: displayOptions },
    comparisonFailed,
    comparisons,
    content: contentView,
    createOption,
    deciding:
      deciding &&
      local.status === "ready" &&
      (step === "clip" || (step === "wait" && !destinations.error)),
    destination:
      destination && withReadyDestinationIcon(destination, readyIcons),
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
    overwrite,
    refreshForm,
    reselect,
    restart,
    retryLocal,
    retrySave,
    retrySelection,
    returnFocus,
    save,
    stale,
    view,
  };
}
