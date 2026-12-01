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
import { ListItemRow, ListItemRowText } from "@/components/shared/ListItemRow";
import { ProgressStatus } from "@/components/shared/ProgressStatus";
import { Hint, PaneSubtitle, PaneTitle } from "@/components/shared/Typography";
import { t } from "@/i18n";
import type { NotionFocusRequest, PaneNavigator } from "@/popup/panes";
import { NotionPane } from "@/popup/panes/NotionPane";
import {
  destinationDetails,
  displayDestinationLabel,
  formDestinationLabel,
  formDestinationSummary,
} from "@/popup/panes/notion/destinationLabel";
import { NotionErrorNotice } from "@/popup/panes/notion/NotionErrorNotice";
import { NotionFormEditor } from "@/popup/panes/notion/NotionFormEditor";
import { NotionTokenSettings } from "@/popup/panes/notion/NotionTokenSettings";
import { sendNotionRequest } from "@/popup/panes/notion/notionRuntime";
import { useNotionConfirmation } from "@/popup/panes/notion/useNotionConfirmation";
import { useNotionDestinations } from "@/popup/panes/notion/useNotionDestinations";
import {
  type NotionFormComparison,
  useNotionFormComparisons,
} from "@/popup/panes/notion/useNotionFormComparisons";
import { useNotionSettings } from "@/popup/panes/notion/useNotionSettings";
import type { PopupPaneBaseProps } from "@/popup/panes/types";
import type {
  NotionDatabaseOption,
  NotionError,
  NotionForm,
} from "@/schemas/notion";

import { notionDestinationId } from "@/utils/notion_destination";

type Editor = { type: "new" } | { type: "edit"; form: NotionForm };
type ReturnFocus = { formId?: string };

type OptionsView = Editor | { type: "created" | "clip"; form: NotionForm };
type NavigationGuard = (proceed: () => void) => void;

type NotionOptionsPaneProps = PopupPaneBaseProps & {
  focusRequest: NotionFocusRequest | null;
  navigationGuard: React.RefObject<NavigationGuard | null>;
  navigate: PaneNavigator;
};

function canRetryDestinations(
  hasToken: boolean,
  loading: boolean,
  failed: boolean | undefined
): boolean {
  return hasToken && !loading && Boolean(failed);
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
  const { forms, reload, setForms } = state;
  const hasToken = Boolean(state.savedToken);
  const destinations = useNotionDestinations(runtime, forms, state.savedToken);
  const { comparisons, failed } = useNotionFormComparisons(
    runtime,
    forms,
    destinations.options
  );
  const { blocked: deleteBlocked, comparison: pendingComparison } =
    getDeletionAvailability(comparisons, pendingDeletion, forms);
  const destinationFor = (form?: NotionForm) =>
    form && destinations.options?.get(notionDestinationId(form));
  const ready = state.local.status === "ready";
  const needsDestinationRefresh = canRetryDestinations(
    hasToken,
    destinations.loading,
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
    if (focusRequest.target === "notion-new-form" && hasToken && forms) {
      setNewFormKey((key) => key + 1);
      setView({ type: "new" });
      return;
    }
    const target =
      focusRequest.target === "notion-forms" ? "notion-forms" : "notion-token";
    setView(null);
    if (target === "notion-token") {
      setTokenOpen(true);
    }
    setFocusTarget(target);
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

  const reloadEditor = useCallback(async () => {
    const loaded = await reload();
    if (loaded.status !== "ready" || !loaded.forms) {
      return;
    }
    const next = loaded.forms.find((form) => form.id === editedForm?.id);
    if (next) {
      setDirty(false);
      setView({ form: next, type: "edit" });
    } else {
      closeEditor();
    }
  }, [closeEditor, editedForm?.id, reload]);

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
      setView({ type: "new" });
    }
  }, [hasToken]);
  const editForm = useCallback(
    (form: NotionForm) => setView({ form, type: "edit" }),
    []
  );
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
  const cancelEditing = useCallback(
    () => requestLeave(() => closeEditor(editedForm?.id)),
    [closeEditor, editedForm?.id, requestLeave]
  );
  const finishEditing = useCallback(
    (updated: NotionForm[], focusId: string) => {
      setForms(updated);
      setDirty(false);
      const created =
        editor?.type === "new" &&
        updated.find(({ id: formId }) => formId === focusId);
      if (created) {
        setView({ form: created, type: "created" });
      } else {
        closeEditor(focusId);
      }
    },
    [closeEditor, editor?.type, setForms]
  );
  const startClip = useCallback((form: NotionForm) => {
    setView({ form, type: "clip" });
  }, []);
  const backFromClip = useCallback(
    () => closeEditor(view?.type === "clip" ? view.form.id : undefined),
    [closeEditor, view]
  );
  const reloadWithConfirmation = useCallback(() => {
    requestLeave(() => {
      reloadEditor();
    });
  }, [reloadEditor, requestLeave]);
  const toggleToken = useCallback(() => setTokenOpen((open) => !open), []);
  if (editor) {
    return (
      <PaneCard onFocusCapture={trackFocus}>
        <NotionFormEditor
          key={
            editedForm ? `${editedForm.id}-${editedForm.revision}` : newFormKey
          }
          form={editedForm}
          knownDestination={destinationFor(editedForm)}
          onCancel={cancelEditing}
          onDirtyChange={setDirty}
          onReload={reloadWithConfirmation}
          onSaved={finishEditing}
          confirmDestinationChange={confirm}
          runtime={runtime}
          savedToken={state.savedToken}
          stale={stale}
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
        <NotionFormsFeedback
          count={forms?.length}
          hasToken={hasToken}
          onRetry={reload}
          tokenAvailable={state.savedToken !== null}
        />
        {destinations.loading ? (
          <ProgressStatus label={t("notionPane.loading")} standalone />
        ) : null}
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
        {forms?.map((form) => (
          <NotionFormRow
            activeDeletion={pendingDeletion?.id === form.id}
            comparison={comparisons.get(form.id)}
            destination={destinationFor(form)}
            form={form}
            loading={destinations.loading}
            key={form.id}
            locked={Boolean(pendingDeletion)}
            onClip={startClip}
            onEdit={editForm}
            onRequestDeletion={setPendingDeletion}
            registerRow={registerRow}
          />
        ))}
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

function NotionFormsFeedback({
  count,
  hasToken,
  onRetry,
  tokenAvailable,
}: {
  count?: number;
  hasToken: boolean;
  onRetry: () => void;
  tokenAvailable: boolean;
}): React.JSX.Element | null {
  if (count === undefined) {
    return (
      <Stack spacing="small">
        <NotionErrorNotice error={{ kind: "storage" }} />
        <ButtonRow>
          <Button onClick={onRetry} size="small" type="button" variant="ghost">
            {t("notionPane.retry")}
          </Button>
        </ButtonRow>
      </Stack>
    );
  }
  if (!hasToken && tokenAvailable) {
    return <Hint>{t("notionPane.tokenMissing")}</Hint>;
  }
  return hasToken && count === 0 ? (
    <Hint>{t("settings.notion.emptyForms")}</Hint>
  ) : null;
}

function NotionOptionsLoading({
  loading,
  onRetry,
}: {
  loading: boolean;
  onRetry: () => void;
}): React.JSX.Element {
  return (
    <PaneCard>
      {loading ? (
        <ProgressStatus label={t("notionPane.loading")} standalone />
      ) : (
        <>
          <NotionErrorNotice error={{ kind: "storage" }} />
          <ButtonRow>
            <Button onClick={onRetry} type="button" variant="ghost">
              {t("notionPane.retry")}
            </Button>
          </ButtonRow>
        </>
      )}
    </PaneCard>
  );
}

function CreatedNotionForm({
  comparison,
  destination,
  form,
  loading,
  onBack,
  onClip,
}: {
  comparison?: NotionFormComparison;
  destination?: NotionDatabaseOption;
  form: NotionForm;
  loading: boolean;
  onBack: (id: string) => void;
  onClip: (form: NotionForm) => void;
}): React.JSX.Element {
  const heading = useRef<HTMLHeadingElement | null>(null);
  const clip = useCallback(() => onClip(form), [form, onClip]);
  const back = useCallback(() => onBack(form.id), [form.id, onBack]);
  useEffect(() => {
    heading.current?.focus();
  }, []);

  const details = destinationDetails(destination);
  const checkingDestination = loading || comparison?.loading;
  const canClip = destination && !checkingDestination && !comparison?.blocked;
  return (
    <PaneCard>
      <PaneTitle ref={heading} tabIndex={-1}>
        {destination
          ? t("settings.notion.formCreated", {
              name: displayDestinationLabel(destination.label),
            })
          : t("settings.notion.formCreatedWithoutName")}
      </PaneTitle>
      {details ? <Hint>{details}</Hint> : null}
      {canClip ? null : (
        <Hint role="status">
          {t(
            checkingDestination
              ? "settings.notion.checkingCreatedDestination"
              : "settings.notion.retryCreatedDestination"
          )}
        </Hint>
      )}
      <ButtonRow>
        <Button
          disabled={!canClip}
          onClick={clip}
          type="button"
          variant="primary"
        >
          {t("settings.notion.clipForm")}
        </Button>
        <Button onClick={back} type="button" variant="ghost">
          {t("notionPane.back")}
        </Button>
      </ButtonRow>
    </PaneCard>
  );
}

function NotionDeleteConfirmation({
  blocked,
  cancelRef,
  comparison,
  deleting,
  destination,
  error,
  form,
  onCancel,
  onDelete,
}: {
  blocked: boolean;
  cancelRef: React.RefObject<HTMLButtonElement | null>;
  comparison?: NotionFormComparison;
  deleting: boolean;
  destination?: NotionDatabaseOption;
  error: NotionError | null;
  form: NotionForm;
  onCancel: () => void;
  onDelete: () => void;
}): React.JSX.Element {
  return (
    <Stack spacing="small">
      <Hint>
        {t("settings.notion.deleteConfirm", {
          name: formDestinationLabel(destination, form, comparison?.text),
        })}
      </Hint>
      {error ? <NotionErrorNotice error={error} /> : null}
      <ButtonRow>
        <Button
          disabled={deleting || blocked}
          onClick={onDelete}
          size="small"
          type="button"
          variant="danger"
        >
          {t("common.delete")}
        </Button>
        <Button
          disabled={deleting}
          onClick={onCancel}
          ref={cancelRef}
          size="small"
          type="button"
          variant="ghost"
        >
          {t("settings.notion.cancel")}
        </Button>
      </ButtonRow>
    </Stack>
  );
}

type NotionFormRowProps = {
  comparison?: NotionFormComparison;
  activeDeletion: boolean;
  destination?: NotionDatabaseOption;
  form: NotionForm;
  loading: boolean;
  locked: boolean;
  onClip: (form: NotionForm) => void;
  onEdit: (form: NotionForm) => void;
  onRequestDeletion: (form: NotionForm) => void;
  registerRow: (formId: string, button: HTMLElement | null) => void;
};

function NotionFormRow({
  activeDeletion,
  comparison,
  destination,
  form,
  loading,
  locked,
  onClip,
  onEdit,
  onRequestDeletion,
  registerRow,
}: NotionFormRowProps): React.JSX.Element {
  const clip = useCallback(() => onClip(form), [form, onClip]);
  const edit = useCallback(() => onEdit(form), [form, onEdit]);
  const requestDeletion = useCallback(
    () => onRequestDeletion(form),
    [form, onRequestDeletion]
  );
  const setButtonRef = useCallback(
    (button: HTMLElement | null) => registerRow(form.id, button),
    [form.id, registerRow]
  );

  const label = formDestinationLabel(destination, form, comparison?.text);
  return (
    <ListItemRow
      actions={
        <>
          <Button
            aria-label={t("settings.notion.clipNamedForm", { name: label })}
            disabled={locked || !destination || comparison?.blocked}
            onClick={clip}
            size="small"
            type="button"
            variant="ghost"
          >
            {t("settings.notion.clipForm")}
          </Button>
          <Button
            aria-label={t("settings.notion.editForm", { name: label })}
            disabled={locked}
            onClick={edit}
            ref={setButtonRef}
            size="small"
            type="button"
            variant="ghost"
          >
            {t("common.edit")}
          </Button>
          <Button
            aria-label={t("settings.notion.deleteForm", { name: label })}
            aria-expanded={activeDeletion}
            disabled={locked || comparison?.blocked}
            onClick={requestDeletion}
            size="small"
            type="button"
            variant="danger"
          >
            {t("common.delete")}
          </Button>
        </>
      }
    >
      <ListItemRowText
        title={
          destination?.label ||
          t(
            loading ? "notionPane.loading" : "settings.notion.repairDestination"
          )
        }
      />
      <Hint>{formDestinationSummary(destination, form, comparison?.text)}</Hint>
    </ListItemRow>
  );
}
