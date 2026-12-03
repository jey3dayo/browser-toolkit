import { Result } from "@praha/byethrow";
import {
  type FocusEvent,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { Icon } from "@/components/icon";
import { Button } from "@/components/shared/Button";
import {
  ButtonRow,
  PaneCard,
  RowBetween,
  Stack,
} from "@/components/shared/Layout";
import { ProgressStatus } from "@/components/shared/ProgressStatus";
import { PaneSubtitle } from "@/components/shared/Typography";
import { t } from "@/i18n";
import type { NotionFocusRequest, PaneNavigator } from "@/popup/panes";
import { NotionPane } from "@/popup/panes/NotionPane";
import { NotionFormEditor } from "@/popup/panes/notion/NotionFormEditor";
import {
  CreatedNotionForm,
  NotionDeleteConfirmation,
  NotionDestinationsNotice,
  NotionFormRows,
  NotionFormsFeedback,
  NotionFormsNotice,
  NotionOptionsLoading,
} from "@/popup/panes/notion/NotionOptionsViews";
import { NotionTokenSettings } from "@/popup/panes/notion/NotionTokenSettings";
import {
  findNotionForm,
  type ListNotice,
  type OptionsView,
  resolveNotionFocusRequest,
} from "@/popup/panes/notion/notionOptionsView";
import { sendNotionRequest } from "@/popup/panes/notion/notionRuntime";
import { useNotionConfirmation } from "@/popup/panes/notion/useNotionConfirmation";
import { useNotionDestinations } from "@/popup/panes/notion/useNotionDestinations";
import {
  type NotionFormComparison,
  useNotionFormComparisons,
} from "@/popup/panes/notion/useNotionFormComparisons";
import {
  useFormsIgnoringOrder,
  useNotionFormOrder,
} from "@/popup/panes/notion/useNotionFormOrder";
import { useNotionOptionsEditing } from "@/popup/panes/notion/useNotionOptionsEditing";
import { useNotionSettings } from "@/popup/panes/notion/useNotionSettings";
import type { PopupPaneBaseProps } from "@/popup/panes/types";
import type {
  NotionDatabaseOption,
  NotionError,
  NotionForm,
} from "@/schemas/notion";

import { notionDestinationId } from "@/utils/notion_destination";
import { canRetryNotionError } from "@/utils/notion_rate_limit";

type ReturnFocus = { formId?: string };
type NavigationGuard = (proceed: () => void) => void;

type NotionOptionsPaneProps = PopupPaneBaseProps & {
  focusRequest: NotionFocusRequest | null;
  navigationGuard: React.RefObject<NavigationGuard | null>;
  navigate: PaneNavigator;
};

function canRetryDestinations(
  hasToken: boolean,
  { error, loading, staleSince }: ReturnType<typeof useNotionDestinations>,
  failed: boolean | undefined
): boolean {
  return (
    hasToken &&
    !loading &&
    Boolean(failed || staleSince) &&
    !(error && !canRetryNotionError(error))
  );
}

function getDeletionAvailability(
  comparisons: ReadonlyMap<string, NotionFormComparison>,
  pending: NotionForm | null,
  forms: NotionForm[] | null
) {
  const comparison = comparisons.get(pending?.id ?? "");
  return {
    blocked:
      comparison?.blocked ?? !forms?.some((form) => form.id === pending?.id),
    comparison,
  };
}

function clipBlocked(
  form: NotionForm | undefined,
  destination: NotionDatabaseOption | undefined,
  comparisons: ReadonlyMap<string, NotionFormComparison>
): boolean {
  return !(form && destination) || Boolean(comparisons.get(form.id)?.blocked);
}

function formsForDestinationLookup(
  forms: NotionForm[] | null,
  view: OptionsView | null,
  requested: NotionFocusRequest | null,
  handled: NotionFocusRequest | null
) {
  return view?.type === "new" ||
    view?.type === "clip" ||
    (requested !== handled && requested?.target === "notion-new-form")
    ? null
    : forms;
}

export function NotionOptionsPane({
  focusRequest,
  navigationGuard,
  navigate,
  notify,
  runtime,
}: NotionOptionsPaneProps): React.JSX.Element {
  const state = useNotionSettings(runtime);
  const tokenInputRef = useRef<HTMLInputElement | null>(null);
  const formsRef = useRef<HTMLElement | null>(null);
  const handledFocus = useRef<NotionFocusRequest | null>(null);
  const [focusTarget, setFocusTarget] = useState<
    "notion-token" | "notion-forms" | null
  >(null);
  const [tokenOpen, setTokenOpen] = useState<boolean | null>(null);
  const [dirty, setDirty] = useState(false);
  const { confirmation, confirm } = useNotionConfirmation();
  const lastFocused = useRef<HTMLElement | null>(null);
  const trackFocus = useCallback((event: FocusEvent<HTMLElement>) => {
    lastFocused.current = event.target;
  }, []);
  const requestLeave = useCallback<NavigationGuard>(
    (proceed) => {
      if (dirty) {
        confirm(proceed, undefined, lastFocused.current);
      } else {
        proceed();
      }
    },
    [confirm, dirty]
  );

  useEffect(() => {
    navigationGuard.current = dirty ? requestLeave : null;
    return () => {
      navigationGuard.current = null;
    };
  }, [dirty, navigationGuard, requestLeave]);

  const id = useId();
  const newButton = useRef<HTMLButtonElement | null>(null);
  const rowButtons = useRef(new Map<string, HTMLElement>());
  const cancelDeleteButton = useRef<HTMLButtonElement | null>(null);
  const deletePending = useRef<boolean>(false);
  const [view, setView] = useState<OptionsView | null>(null);
  const [newFormKey, setNewFormKey] = useState(0);
  const editor = view?.type === "new" || view?.type === "edit" ? view : null;
  const [pendingDeletion, setPendingDeletion] = useState<NotionForm | null>(
    null
  );
  const [deleting, setDeleting] = useState(false);
  const [deletionError, setDeletionError] = useState<NotionError | null>(null);
  const [returnFocus, setReturnFocus] = useState<ReturnFocus | null>(null);
  const [listNotice, setListNotice] = useState<ListNotice | null>(null);
  const { forms, reload, setForms, showForms } = state;
  const order = useNotionFormOrder({
    forms,
    reload,
    runtime,
    setForms,
    showForms,
  });
  const hasToken = Boolean(state.savedToken);
  const resolvedForms = useFormsIgnoringOrder(
    formsForDestinationLookup(forms, view, focusRequest, handledFocus.current)
  );
  const destinations = useNotionDestinations(
    runtime,
    resolvedForms,
    state.savedToken,
    true
  );
  const { comparisons, failed } = useNotionFormComparisons(
    runtime,
    resolvedForms,
    destinations.options
  );
  const { blocked: deleteBlocked, comparison: pendingComparison } =
    getDeletionAvailability(comparisons, pendingDeletion, forms);
  const destinationFor = (form?: NotionForm) =>
    form && destinations.options?.get(notionDestinationId(form));
  const ready = state.local.status === "ready";
  const needsDestinationRefresh = canRetryDestinations(
    hasToken,
    destinations,
    failed || forms?.some((form) => !destinationFor(form))
  );

  useEffect(() => {
    if (ready) {
      setTokenOpen((open) => open ?? !hasToken);
    }
  }, [hasToken, ready]);

  useEffect(() => {
    if (!focusRequest || focusRequest === handledFocus.current || !ready) {
      return;
    }
    handledFocus.current = focusRequest;
    setDirty(false);
    setPendingDeletion(null);
    setReturnFocus(null);
    const requested = resolveNotionFocusRequest(focusRequest, forms, hasToken);
    setListNotice(requested.notice);
    setView(requested.view);
    if (requested.view?.type === "new") {
      setNewFormKey((key) => key + 1);
    }
    if (requested.focus === "notion-token") {
      setTokenOpen(true);
    }
    setFocusTarget(requested.focus);
  }, [focusRequest, forms, hasToken, ready]);

  useEffect(() => {
    if (focusTarget) {
      (focusTarget === "notion-token"
        ? tokenInputRef.current
        : formsRef.current
      )?.focus();
      setFocusTarget(null);
    }
  }, [focusTarget]);

  useEffect(() => {
    if (pendingDeletion) {
      cancelDeleteButton.current?.focus();
    }
  }, [pendingDeletion]);

  useEffect(() => {
    if (returnFocus && !view && !pendingDeletion) {
      const target = returnFocus.formId
        ? rowButtons.current.get(returnFocus.formId)
        : null;
      (target ?? newButton.current)?.focus();
    }
  }, [pendingDeletion, returnFocus, view]);

  const editedForm = editor?.type === "edit" ? editor.form : undefined;
  const stale = Boolean(
    editedForm &&
      forms?.find((form) => form.id === editedForm.id)?.revision !==
        editedForm.revision
  );

  const closeEditor = useCallback((formId?: string): void => {
    setView(null);
    setDirty(false);
    setReturnFocus({ formId });
  }, []);

  const {
    backFromClip,
    cancelEditing,
    editFromClip,
    editForm,
    editing,
    finishEditing,
    startClip,
    tryClip,
  } = useNotionOptionsEditing({
    closeEditor,
    forms,
    requestLeave,
    setDirty,
    setForms,
    setListNotice,
    setView,
    view,
  });

  const reloadEditor = useCallback(async () => {
    const loaded = await reload();
    if (loaded.status !== "ready" || !loaded.forms) {
      return;
    }
    const next = findNotionForm(loaded.forms, editing?.form.id);
    if (next && editing) {
      setDirty(false);
      setView({ form: next, origin: editing.origin, type: "edit" });
    } else {
      closeEditor();
    }
  }, [closeEditor, editing, reload]);

  const closeDelete = useCallback(() => {
    setReturnFocus({ formId: pendingDeletion?.id });
    setPendingDeletion(null);
    setDeletionError(null);
  }, [pendingDeletion?.id]);

  const deleteForm = useCallback(async () => {
    const form = pendingDeletion;
    if (!form || deleteBlocked || deletePending.current) {
      return;
    }
    deletePending.current = true;
    setDeleting(true);
    setDeletionError(null);
    const index =
      forms?.findIndex(({ id: formId }) => formId === form.id) ?? -1;
    const result = await sendNotionRequest(runtime, {
      action: "notionMutateForm",
      mutation: {
        formId: form.id,
        operation: "delete",
        revision: form.revision,
      },
    });
    deletePending.current = false;
    setDeleting(false);
    if (Result.isFailure(result)) {
      setDeletionError(result.error);
      return;
    }
    setForms(result.value);
    setPendingDeletion(null);
    setReturnFocus({ formId: result.value[index]?.id });
  }, [deleteBlocked, forms, pendingDeletion, runtime, setForms]);

  const openNewEditor = useCallback(() => {
    if (hasToken) {
      setListNotice(null);
      setView({ type: "new" });
    }
  }, [hasToken]);
  const registerRow = useCallback(
    (formId: string, button: HTMLElement | null) => {
      if (button) {
        rowButtons.current.set(formId, button);
        return;
      }
      rowButtons.current.delete(formId);
    },
    []
  );
  const reloadWithConfirmation = useCallback(() => {
    requestLeave(() => {
      reloadEditor();
    });
  }, [reloadEditor, requestLeave]);
  const toggleToken = useCallback(() => setTokenOpen((open) => !open), []);
  const openTokenSettings = useCallback(
    () =>
      requestLeave(() => {
        setView(null);
        setDirty(false);
        setReturnFocus(null);
        setListNotice(null);
        setTokenOpen(true);
        setFocusTarget("notion-token");
      }),
    [requestLeave]
  );
  if (editor) {
    return (
      <PaneCard onFocusCapture={trackFocus}>
        <NotionFormEditor
          key={
            editedForm ? `${editedForm.id}-${editedForm.revision}` : newFormKey
          }
          form={editedForm}
          initialSection={editing?.section}
          knownDestination={destinationFor(editedForm)}
          onCancel={cancelEditing}
          onDirtyChange={setDirty}
          onOpenTokenSettings={openTokenSettings}
          onReload={reloadWithConfirmation}
          onSaved={finishEditing}
          onTryClip={tryClip}
          confirmDestinationChange={confirm}
          runtime={runtime}
          savedToken={state.savedToken}
          stale={stale}
          tryClipDisabled={clipBlocked(
            editedForm,
            destinationFor(editedForm),
            comparisons
          )}
        />
        {confirmation}
      </PaneCard>
    );
  }
  if (view?.type === "clip") {
    return (
      <div onFocusCapture={trackFocus}>
        <NotionPane
          initialForm={view.form}
          navigate={navigate}
          notify={notify}
          onBack={backFromClip}
          onDirtyChange={setDirty}
          onEditForm={editFromClip}
          resumeTarget={view.resume}
          runtime={runtime}
          surface="options"
        />
        {confirmation}
      </div>
    );
  }
  if (view?.type === "created") {
    return (
      <CreatedNotionForm
        comparison={comparisons.get(view.form.id)}
        destination={destinationFor(view.form)}
        form={view.form}
        loading={destinations.loading}
        onBack={closeEditor}
        onClip={startClip}
      />
    );
  }

  if (!ready) {
    return (
      <NotionOptionsLoading
        loading={state.local.status === "loading"}
        onRetry={reload}
      />
    );
  }

  const showToken = !hasToken || tokenOpen === true;

  return (
    <PaneCard>
      <Stack spacing="small">
        {hasToken ? (
          <NotionConnectionToggle expanded={showToken} onToggle={toggleToken} />
        ) : null}
        {showToken ? (
          <NotionTokenSettings state={state} tokenInputRef={tokenInputRef} />
        ) : null}
      </Stack>
      <section
        aria-labelledby={id}
        className="stack-sm"
        data-testid="notion-forms"
        ref={formsRef}
        tabIndex={-1}
      >
        <RowBetween>
          <PaneSubtitle id={id}>{t("settings.notion.forms")}</PaneSubtitle>
          {forms ? (
            <Button
              aria-disabled={!hasToken}
              disabled={Boolean(pendingDeletion)}
              onClick={openNewEditor}
              ref={newButton}
              size="small"
              type="button"
              variant={newFormVariant(forms.length, hasToken)}
            >
              {t(
                forms.length === 0
                  ? "settings.notion.firstForm"
                  : "notionPane.createForm"
              )}
            </Button>
          ) : null}
        </RowBetween>
        <NotionFormsNotice notice={listNotice} />
        <NotionFormsFeedback
          count={forms?.length}
          hasToken={hasToken}
          onRetry={reload}
          tokenAvailable={state.savedToken !== null}
        />
        {destinations.loading ? (
          <ProgressStatus label={t("notionPane.loading")} standalone />
        ) : null}
        <NotionDestinationsNotice
          error={destinations.error}
          staleSince={destinations.staleSince}
        />
        {needsDestinationRefresh ? (
          <ButtonRow>
            <Button
              onClick={destinations.refresh}
              size="small"
              type="button"
              variant="ghost"
            >
              {t("settings.notion.refresh")}
            </Button>
          </ButtonRow>
        ) : null}
        <NotionFormRows
          comparisons={comparisons}
          destinations={destinations.options}
          forms={forms}
          loading={destinations.loading}
          onClip={startClip}
          onEdit={editForm}
          onReload={order.reloadForms}
          onReorder={order.reorder}
          onRequestDeletion={setPendingDeletion}
          orderError={order.error}
          pendingDeletion={pendingDeletion}
          registerRow={registerRow}
        />
        {pendingDeletion ? (
          <NotionDeleteConfirmation
            blocked={deleteBlocked}
            comparison={pendingComparison}
            deleting={deleting}
            destination={destinationFor(pendingDeletion)}
            error={deletionError}
            form={pendingDeletion}
            onCancel={closeDelete}
            onDelete={deleteForm}
            cancelRef={cancelDeleteButton}
          />
        ) : null}
      </section>
    </PaneCard>
  );
}

function newFormVariant(count: number, hasToken: boolean): "ghost" | "primary" {
  return count === 0 && hasToken ? "primary" : "ghost";
}

function NotionConnectionToggle({
  expanded,
  onToggle,
}: {
  expanded: boolean;
  onToggle: () => void;
}): React.JSX.Element {
  return (
    <ButtonRow>
      <Button
        aria-expanded={expanded}
        onClick={onToggle}
        size="small"
        type="button"
        variant="ghost"
      >
        <Icon
          aria-hidden="true"
          name={expanded ? "chevron-down" : "chevron-right"}
          size={14}
        />
        {t("settings.notion.connectionSettings")}
      </Button>
    </ButtonRow>
  );
}
