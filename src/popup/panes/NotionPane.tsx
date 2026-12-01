import { Result } from "@praha/byethrow";
import { useCallback, useEffect, useId, useRef } from "react";
import { is } from "valibot";
import { Button } from "@/components/shared/Button";
import { PaneCard, RowBetween } from "@/components/shared/Layout";
import { ProgressStatus } from "@/components/shared/ProgressStatus";
import { Hint, PaneTitle } from "@/components/shared/Typography";
import { t } from "@/i18n";
import type {
  NotionFocusTarget,
  PaneNavigator,
  PaneSurface,
} from "@/popup/panes";
import {
  destinationDetails,
  displayDestinationLabel,
} from "@/popup/panes/notion/destinationLabel";
import { NotionEditor } from "@/popup/panes/notion/NotionEditor";
import { NotionFormList } from "@/popup/panes/notion/NotionFormList";
import {
  type DestinationState,
  NotionDestinationRecovery,
  NotionRecovery,
} from "@/popup/panes/notion/NotionRecovery";
import { NotionSavedPage } from "@/popup/panes/notion/NotionSavedPage";
import { NotionUnknownOutcome } from "@/popup/panes/notion/NotionUnknownOutcome";
import { canUseNotionUrlColumn } from "@/popup/panes/notion/notionClipInput";
import {
  type EditingClip,
  type LocalClipState,
  useNotionClip,
} from "@/popup/panes/notion/useNotionClip";
import { useNotionConfirmation } from "@/popup/panes/notion/useNotionConfirmation";
import type { PopupPaneBaseProps } from "@/popup/panes/types";
import {
  ensureNotionTokenConfigured,
  type TokenGuardDeps,
} from "@/popup/token_guard";
import {
  type NotionCreatedPage,
  type NotionCreatePageInput,
  NotionCreatePageSuccessSchema,
  type NotionDatabaseOption,
  type NotionError,
  type NotionForm,
} from "@/schemas/notion";

type NotionPaneProps = PopupPaneBaseProps & {
  initialForm?: NotionForm;
  isActive?: boolean;
  onBack?: () => void;
  onDirtyChange?: (dirty: boolean) => void;
  navigate: PaneNavigator;
  surface: PaneSurface;
};

type NotionClipEditorProps = {
  active: EditingClip;
  changed: boolean;
  hasForm: boolean;
  headingId: string;
  isActive: boolean;
  localUnavailable: boolean;
  destinationState: DestinationState;
  retryDestination: () => void;
  surface: PaneSurface;
  changeInput: (input: NotionCreatePageInput) => void;
  manageForms: () => void;
  openTokenSettings: () => void;
  refreshForm: () => void;
  save: () => void;
};

function clipDestinationState(
  local: LocalClipState,
  destination: NotionDatabaseOption | undefined,
  loading: boolean
): DestinationState {
  if (destination) {
    return "resolved";
  }
  if (loading) {
    return "loading";
  }
  return local.status === "ready" && !local.token
    ? "token-missing"
    : "unavailable";
}

function editorIssue(
  active: EditingClip,
  changed: boolean,
  localUnavailable: boolean,
  destinationState: DestinationState
): NotionError | undefined {
  if (changed) {
    return { kind: "stale-form" };
  }
  if (localUnavailable) {
    return { kind: "storage" };
  }
  if (destinationState === "token-missing") {
    return { kind: "token-missing" };
  }
  if (
    destinationState === "unavailable" ||
    !canUseNotionUrlColumn(active.draft)
  ) {
    return { kind: "unavailable-destination" };
  }
  return active.error;
}

function useNotionSaveFocus(
  save: () => void,
  busy: boolean,
  hasError: boolean,
  isActive: boolean
) {
  const activeFocus = useRef<HTMLElement | null>(null);
  const saveButton = useRef<HTMLElement | null>(null);
  const submit = useCallback(() => {
    const { activeElement } = document;
    activeFocus.current =
      activeElement instanceof window.HTMLElement ? activeElement : null;
    save();
  }, [save]);

  useEffect(() => {
    if (!isActive || busy || !activeFocus.current) {
      return;
    }
    const previous = activeFocus.current;
    activeFocus.current = null;
    if (hasError) {
      (previous.isConnected ? previous : saveButton.current)?.focus();
    }
  }, [busy, hasError, isActive]);

  return { saveButton, submit };
}

function shouldRetryDestination(
  state: DestinationState,
  error?: NotionError
): boolean {
  return (
    error?.kind === "stale-connection" ||
    (state === "unavailable" && error?.kind === "unavailable-destination")
  );
}

function NotionClipEditor({
  active,
  changed,
  destinationState,
  hasForm,
  headingId,
  isActive,
  localUnavailable,
  changeInput,
  manageForms,
  openTokenSettings,
  refreshForm,
  retryDestination,
  save,
  surface,
}: NotionClipEditorProps): React.JSX.Element {
  const { busy, draft } = active;
  const blocked =
    changed ||
    localUnavailable ||
    destinationState !== "resolved" ||
    !canUseNotionUrlColumn(draft);
  const error = editorIssue(
    active,
    changed,
    localUnavailable,
    destinationState
  );
  const issueKind = error?.kind;
  const showRefresh =
    (changed && hasForm) ||
    issueKind === "not-found" ||
    issueKind === "forbidden" ||
    issueKind === "unavailable-destination" ||
    issueKind === "stale-connection" ||
    localUnavailable;

  const retryEditor = shouldRetryDestination(destinationState, error)
    ? retryDestination
    : refreshForm;

  const { saveButton, submit } = useNotionSaveFocus(
    save,
    Boolean(busy),
    Boolean(error),
    isActive
  );

  return (
    <NotionEditor
      active={active}
      blocked={blocked}
      changed={changed}
      destinationState={destinationState}
      error={error}
      headingId={headingId}
      changeInput={changeInput}
      manageForms={manageForms}
      openTokenSettings={openTokenSettings}
      retry={showRefresh ? retryEditor : undefined}
      saveButton={saveButton}
      submit={submit}
      surface={surface}
    />
  );
}

export function NotionPane({
  initialForm,
  isActive = true,
  navigate,
  notify,
  onBack,
  onDirtyChange,
  runtime,
  surface,
}: NotionPaneProps): React.JSX.Element {
  const headingId = useId();
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  const manageRef = useRef<HTMLElement | null>(null);
  const rows = useRef(new Map<string, HTMLElement>());
  const dirtyRef = useRef<boolean>(false);
  const { confirm, confirmation } = useNotionConfirmation();
  const goToOptions = useCallback(
    (focus: NotionFocusTarget) => {
      const proceed = () =>
        navigate("pane-notion", { focus, surface: "options" });
      if (surface === "popup" && dirtyRef.current) {
        confirm(proceed);
      } else {
        proceed();
      }
    },
    [confirm, navigate, surface]
  );

  const openTokenSettings = useCallback(
    () => goToOptions("notion-token"),
    [goToOptions]
  );
  const manageForms = useCallback(
    () => goToOptions("notion-forms"),
    [goToOptions]
  );
  const createForm = useCallback(
    () => goToOptions("notion-new-form"),
    [goToOptions]
  );
  const navigateFromGuard = useCallback<PaneNavigator>(
    () => openTokenSettings(),
    [openTokenSettings]
  );
  const showGuardNotification = useCallback<TokenGuardDeps["showNotification"]>(
    (options) => {
      if (typeof options === "string") {
        notify.error(options);
        return;
      }
      notify.error({
        description: options.action ? (
          <Button
            onClick={options.action.onClick}
            type="button"
            variant="toastActionLink"
          >
            {options.action.label}
          </Button>
        ) : undefined,
        title: options.message,
      });
    },
    [notify]
  );
  const guardToken = useCallback(async () => {
    const token = await ensureNotionTokenConfigured({
      navigate: navigateFromGuard,
      showNotification: showGuardNotification,
      storageLocalGet: runtime.storageLocalGet,
    });
    return Result.isSuccess(token)
      ? token
      : Result.fail(
          token.error === "missing-token" ? "token-missing" : "storage"
        );
  }, [navigateFromGuard, runtime, showGuardNotification]);

  const clip = useNotionClip(runtime, surface, guardToken);
  const { back, dirty, form, loadSelection, local, returnFocus, view } = clip;
  const { destination, destinations, destinationLoading } = clip;
  const destinationState = clipDestinationState(
    local,
    destination,
    destinationLoading
  );
  const destinationName = displayDestinationLabel(destination?.label);
  const details = destinationDetails(destination);
  useEffect(() => {
    dirtyRef.current = dirty;
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);
  useEffect(() => {
    if (initialForm) {
      loadSelection(initialForm);
    }
  }, [initialForm, loadSelection]);
  const handleBack = useCallback(() => {
    const leave = onBack ?? back;
    if (dirty) {
      confirm(leave);
    } else {
      leave();
    }
  }, [back, confirm, dirty, onBack]);
  const formId = form?.id;
  const saved = view.screen === "saved";
  const registerRow = useCallback((id: string, node: HTMLElement | null) => {
    if (node) {
      rows.current.set(id, node);
    } else {
      rows.current.delete(id);
    }
  }, []);
  const openPage = useCallback(
    (page: NotionCreatedPage) => {
      if (is(NotionCreatePageSuccessSchema, page)) {
        runtime.openUrl(page.url);
      }
    },
    [runtime]
  );

  useEffect(() => {
    if (!isActive) {
      return;
    }
    if (formId) {
      headingRef.current?.focus();
    } else if (returnFocus) {
      (rows.current.get(returnFocus.id) ?? manageRef.current)?.focus();
    }
  }, [formId, isActive, returnFocus, saved]);

  if (view.screen === "list") {
    if (initialForm) {
      return <ProgressStatus label={t("notionPane.loading")} standalone />;
    }
    return (
      <NotionFormList
        createForm={createForm}
        destinations={destinations}
        local={local}
        manageForms={manageForms}
        manageRef={manageRef}
        onSelect={clip.loadSelection}
        openTokenSettings={openTokenSettings}
        registerRow={registerRow}
        retryLocal={clip.retryLocal}
        runtime={runtime}
      />
    );
  }
  if (view.screen === "saved") {
    return (
      <NotionSavedPage
        back={handleBack}
        headingRef={headingRef}
        openPage={openPage}
        page={view.page}
      />
    );
  }

  return (
    <PaneCard>
      <RowBetween>
        <PaneTitle id={headingId} ref={headingRef} tabIndex={-1}>
          {destinationName}
        </PaneTitle>
        <Button
          disabled={view.screen === "editing" && Boolean(view.busy)}
          onClick={handleBack}
          size="small"
          type="button"
          variant="ghost"
        >
          {t("notionPane.back")}
        </Button>
      </RowBetween>
      {details ? <Hint>{details}</Hint> : null}
      {view.screen === "loading" ? (
        <ProgressStatus label={t("notionPane.loading")} standalone />
      ) : null}
      {view.screen === "load-error" ? (
        <NotionRecovery
          error={view.error}
          manageForms={manageForms}
          openTokenSettings={openTokenSettings}
          retry={clip.retrySelection}
          retryLabel={
            view.error.kind === "tab-changed"
              ? t("notionPane.reselectTab")
              : undefined
          }
        />
      ) : null}
      {view.screen === "editing" && view.error?.kind === "unknown-outcome" ? (
        <NotionUnknownOutcome
          active={view}
          blocked={!clip.canSave}
          destinationName={destinationName}
          destinationRecovery={
            <NotionDestinationRecovery
              state={destinationState}
              manageForms={manageForms}
              openTokenSettings={openTokenSettings}
              retry={destinations.refresh}
            />
          }
          isActive={isActive}
          onConfirmSaved={onBack ?? back}
          onRetry={clip.retrySave}
          openUrl={runtime.openUrl}
          surface={surface}
        />
      ) : null}
      {view.screen === "editing" && view.error?.kind !== "unknown-outcome" ? (
        <NotionClipEditor
          active={view}
          changed={clip.stale}
          destinationState={destinationState}
          hasForm={Boolean(clip.latest)}
          headingId={headingId}
          isActive={isActive}
          localUnavailable={local.status === "error"}
          changeInput={clip.changeInput}
          manageForms={manageForms}
          openTokenSettings={openTokenSettings}
          refreshForm={clip.refreshForm}
          retryDestination={destinations.refresh}
          save={clip.save}
          surface={surface}
        />
      ) : null}
      {confirmation}
    </PaneCard>
  );
}
