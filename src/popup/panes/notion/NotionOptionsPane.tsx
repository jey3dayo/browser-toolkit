import {
  type FocusEvent,
  useCallback,
  useEffect,
  useReducer,
  useRef,
} from "react";
import { Icon } from "@/components/icon";
import { Button } from "@/components/shared/Button";
import { ButtonRow, PaneCard, Stack } from "@/components/shared/Layout";
import { t } from "@/i18n";
import type { NotionFocusRequest, PaneNavigator } from "@/popup/panes";
import {
  type NotionClipNavigationGuard,
  NotionPane,
} from "@/popup/panes/NotionPane";
import { ShowNotionClipSource } from "@/popup/panes/notion/NotionClipContent";
import { NotionFormEditor } from "@/popup/panes/notion/NotionFormEditor";
import { NotionOptionsList } from "@/popup/panes/notion/NotionOptionsList";
import {
  CreatedNotionForm,
  NotionOptionsLoading,
} from "@/popup/panes/notion/NotionOptionsViews";
import { NotionTokenSettings } from "@/popup/panes/notion/NotionTokenSettings";
import {
  initialNotionOptionsState,
  notionOptionsReducer,
} from "@/popup/panes/notion/notionOptionsState";
import {
  findNotionForm,
  type OptionsView,
  resolveNotionFocusRequest,
} from "@/popup/panes/notion/notionOptionsView";
import { useNotionConfirmation } from "@/popup/panes/notion/useNotionConfirmation";
import { useNotionDeletion } from "@/popup/panes/notion/useNotionDeletion";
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
import type { NotionDatabaseOption, NotionForm } from "@/schemas/notion";

import { notionDestinationId } from "@/utils/notion_destination";
import { canRetryNotionError } from "@/utils/notion_rate_limit";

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
  const [
    {
      dirty,
      focusTarget,
      listNotice,
      newFormKey,
      returnFocus,
      tokenOpen,
      view,
    },
    dispatch,
  ] = useReducer(notionOptionsReducer, initialNotionOptionsState);
  const setDirty = useCallback(
    (next: boolean) => dispatch({ dirty: next, type: "dirtyChanged" }),
    []
  );
  const { confirmation, confirm } = useNotionConfirmation();
  const clipNavigationGuard = useRef<NotionClipNavigationGuard | null>(null);
  const clipping = view?.type === "clip";
  const lastFocused = useRef<HTMLElement | null>(null);
  const trackFocus = useCallback((event: FocusEvent<HTMLElement>) => {
    if (
      !(
        event.target instanceof Node &&
        event.currentTarget.contains(event.target)
      )
    ) {
      return;
    }
    lastFocused.current = event.target;
  }, []);
  const requestLeave = useCallback<NavigationGuard>(
    (proceed) => {
      const guard = clipNavigationGuard.current;
      if (guard) {
        guard(proceed, lastFocused.current ?? undefined);
      } else if (dirty) {
        confirm(proceed, undefined, lastFocused.current);
      } else {
        proceed();
      }
    },
    [confirm, dirty]
  );

  useEffect(() => {
    navigationGuard.current = clipping || dirty ? requestLeave : null;
    return () => {
      navigationGuard.current = null;
    };
  }, [clipping, dirty, navigationGuard, requestLeave]);

  const newButton = useRef<HTMLButtonElement | null>(null);
  const rowButtons = useRef(new Map<string, HTMLElement>());
  const cancelDeleteButton = useRef<HTMLButtonElement | null>(null);
  const editor = view?.type === "new" || view?.type === "edit" ? view : null;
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
  const returnFocusTo = useCallback(
    (formId?: string) => dispatch({ formId, type: "returnFocusRequested" }),
    []
  );
  const deletion = useNotionDeletion({
    comparisons,
    forms,
    returnFocusTo,
    runtime,
    setForms,
  });
  const { discardPending, pending: pendingDeletion } = deletion;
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
      dispatch({ hasToken, type: "tokenSettled" });
    }
  }, [hasToken, ready]);

  useEffect(() => {
    if (!focusRequest || focusRequest === handledFocus.current || !ready) {
      return;
    }
    handledFocus.current = focusRequest;
    discardPending();
    dispatch({
      requested: resolveNotionFocusRequest(focusRequest, forms, hasToken),
      type: "focusRequested",
    });
  }, [discardPending, focusRequest, forms, hasToken, ready]);

  useEffect(() => {
    if (focusTarget) {
      (focusTarget === "notion-token"
        ? tokenInputRef.current
        : formsRef.current
      )?.focus();
      dispatch({ type: "focusHandled" });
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
    dispatch({ formId, type: "editorClosed" });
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
    dispatch,
    forms,
    requestLeave,
    setForms,
    view,
  });

  const reloadEditor = useCallback(async () => {
    const loaded = await reload();
    if (loaded.status !== "ready" || !loaded.forms) {
      return;
    }
    const next = findNotionForm(loaded.forms, editing?.form.id);
    if (next && editing) {
      dispatch({
        type: "viewSwitched",
        view: { form: next, origin: editing.origin, type: "edit" },
      });
    } else {
      closeEditor();
    }
  }, [closeEditor, editing, reload]);

  const openNewEditor = useCallback(() => {
    if (hasToken) {
      dispatch({ type: "viewOpened", view: { type: "new" } });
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
  const toggleToken = useCallback(() => dispatch({ type: "tokenToggled" }), []);
  const openTokenSettings = useCallback(
    () =>
      requestLeave(() => {
        dispatch({ type: "tokenSettingsOpened" });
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
        <ShowNotionClipSource value>
          <NotionPane
            initialForm={view.form}
            navigationGuard={clipNavigationGuard}
            navigate={navigate}
            notify={notify}
            onBack={backFromClip}
            onEditForm={editFromClip}
            resumeTarget={view.resume}
            runtime={runtime}
            surface="options"
          />
        </ShowNotionClipSource>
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
      <NotionOptionsList
        cancelDeleteRef={cancelDeleteButton}
        comparisons={comparisons}
        deletion={deletion}
        destinations={destinations}
        forms={forms}
        formsRef={formsRef}
        hasToken={hasToken}
        listNotice={listNotice}
        needsDestinationRefresh={needsDestinationRefresh}
        newButtonRef={newButton}
        onClip={startClip}
        onEdit={editForm}
        onNewForm={openNewEditor}
        onReload={reload}
        order={order}
        registerRow={registerRow}
        tokenAvailable={state.savedToken !== null}
      />
    </PaneCard>
  );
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
