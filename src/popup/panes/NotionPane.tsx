import { Result } from "@praha/byethrow";
import {
  type ComponentProps,
  useCallback,
  useEffect,
  useId,
  useReducer,
  useRef,
} from "react";
import { is } from "valibot";
import { Button } from "@/components/shared/Button";
import { PaneCard } from "@/components/shared/Layout";
import { ProgressStatus } from "@/components/shared/ProgressStatus";
import { t } from "@/i18n";
import type {
  HomeFocusRequest,
  NotionEditSection,
  NotionFocusTarget,
  PaneNavigator,
  PaneSurface,
} from "@/popup/panes";
import {
  destinationDetails,
  displayDestinationLabel,
  formDestinationSummary,
} from "@/popup/panes/notion/destinationLabel";
import { NotionClipActionControl } from "@/popup/panes/notion/NotionClipContent";
import {
  headingFocusTarget,
  NotionClipDestinationBlock,
} from "@/popup/panes/notion/NotionClipHeading";
import { NotionEditor } from "@/popup/panes/notion/NotionEditor";
import { NotionExistingPagesNotice } from "@/popup/panes/notion/NotionExistingPages";
import { NotionFormList } from "@/popup/panes/notion/NotionFormList";
import { NotionHeldBody } from "@/popup/panes/notion/NotionHeldBody";
import {
  type DestinationState,
  NotionClipLoadStatus,
  NotionDestinationRecovery,
  NotionRecovery,
} from "@/popup/panes/notion/NotionRecovery";
import { NotionSavedPage } from "@/popup/panes/notion/NotionSavedPage";
import { NotionUnknownOutcome } from "@/popup/panes/notion/NotionUnknownOutcome";
import { canUseNotionUrlColumn } from "@/popup/panes/notion/notionClipInput";
import type { NotionClipContentView } from "@/popup/panes/notion/notionClipPlan";
import type {
  ClipTarget,
  ClipView,
} from "@/popup/panes/notion/notionClipState";
import { rememberNotionForm } from "@/popup/panes/notion/notionLocalState";
import { shownSelection, useHeldCard } from "@/popup/panes/notion/useHeldCard";
import {
  type EditingClip,
  type LocalClipState,
  useNotionClip,
} from "@/popup/panes/notion/useNotionClip";
import { useNotionConfirmation } from "@/popup/panes/notion/useNotionConfirmation";
import type { NotionFormComparison } from "@/popup/panes/notion/useNotionFormComparisons";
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
  type NotionExistingPage,
  type NotionForm,
} from "@/schemas/notion";
import { notionDestinationId } from "@/utils/notion_destination";

type NotionPaneProps = PopupPaneBaseProps & {
  clipIntent?: HomeFocusRequest | null;
  clipTabId?: number | null;
  direct?: boolean;
  initialForm?: NotionForm;
  isActive?: boolean;
  onBack?: () => void;
  onDirtyChange?: (dirty: boolean) => void;
  onEditForm?: (
    form: NotionForm,
    target: ClipTarget | null,
    section?: NotionEditSection
  ) => void;
  navigate: PaneNavigator;
  resumeTarget?: ClipTarget;
  surface: PaneSurface;
};

type NotionSaveTarget = { assignment?: string };

type NotionClipEditorProps = {
  active: EditingClip;
  changed: boolean;
  content: NotionClipContentView;
  dirty: boolean;
  hasForm: boolean;
  headingId: string;
  isActive: boolean;
  localUnavailable: boolean;
  destinationFailure?: NotionError;
  destinationState: DestinationState;
  retryDestination: () => void;
  surface: PaneSurface;
  titleRef: React.Ref<HTMLInputElement>;
  changeInput: (input: NotionCreatePageInput) => void;
  createOption: ComponentProps<typeof NotionEditor>["createOption"];
  dismissExisting: () => void;
  editForm: (section?: NotionEditSection) => void;
  manageForms: () => void;
  openExisting: (page: NotionExistingPage) => void;
  openTokenSettings: () => void;
  refreshForm: () => void;
  save: () => void;
  saveAsNew: () => void;
};

function clipDestinationState(
  local: LocalClipState,
  destination: NotionDatabaseOption | undefined,
  loading: boolean,
  failed: boolean
): DestinationState {
  if (destination) {
    return "resolved";
  }
  if (loading) {
    return "loading";
  }
  if (local.status === "ready" && !local.token) {
    return "token-missing";
  }
  return failed ? "failed" : "unavailable";
}

function clipSaveTarget(
  form: NotionForm | undefined,
  destination: NotionDatabaseOption | undefined,
  local: LocalClipState,
  comparisons: ReadonlyMap<string, NotionFormComparison>
): NotionSaveTarget | undefined {
  if (!(form && destination)) {
    return undefined;
  }
  const sharesDestination =
    local.status === "ready" &&
    local.forms.some(
      (other) =>
        other.id !== form.id &&
        notionDestinationId(other) === notionDestinationId(form)
    );
  return {
    assignment: sharesDestination
      ? formDestinationSummary(undefined, form, comparisons.get(form.id)?.text)
      : undefined,
  };
}

function editorIssue(
  active: EditingClip,
  changed: boolean,
  localUnavailable: boolean,
  destinationState: DestinationState,
  destinationFailure: NotionError | undefined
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
  if (destinationState === "failed" && destinationFailure) {
    return destinationFailure;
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
    state === "failed" ||
    error?.kind === "stale-connection" ||
    (state === "unavailable" && error?.kind === "unavailable-destination")
  );
}

function NotionClipEditor({
  active,
  changed,
  content,
  destinationFailure,
  destinationState,
  dirty,
  hasForm,
  headingId,
  isActive,
  localUnavailable,
  changeInput,
  createOption,
  dismissExisting,
  editForm,
  manageForms,
  openExisting,
  openTokenSettings,
  refreshForm,
  retryDestination,
  save,
  saveAsNew,
  surface,
  titleRef,
}: NotionClipEditorProps): React.JSX.Element {
  const { busy, draft } = active;
  const contentStatusId = useId();
  const blocked =
    changed ||
    localUnavailable ||
    destinationState !== "resolved" ||
    !canUseNotionUrlColumn(draft) ||
    content.plan.blocked;
  const error = editorIssue(
    active,
    changed,
    localUnavailable,
    destinationState,
    destinationFailure
  );
  const issueKind = error?.kind;
  const showRefresh =
    (changed && hasForm) ||
    destinationState === "failed" ||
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

  if (active.existing) {
    return (
      <NotionExistingPagesNotice
        blocked={blocked}
        found={active.existing}
        isActive={isActive}
        onBack={dismissExisting}
        onOpen={openExisting}
        onSaveNew={saveAsNew}
        url={draft.input.url}
      />
    );
  }

  return (
    <NotionEditor
      active={active}
      blocked={blocked}
      changed={changed}
      clipAction={
        <NotionClipActionControl
          content={content}
          disabled={Boolean(busy)}
          form={draft.form}
          onEdit={editForm}
          statusId={contentStatusId}
        />
      }
      destinationState={destinationState}
      dirty={dirty}
      error={error}
      headingId={headingId}
      changeInput={changeInput}
      contentStatusId={content.plan.blocked ? contentStatusId : undefined}
      createOption={createOption}
      manageForms={manageForms}
      openTokenSettings={openTokenSettings}
      retry={showRefresh ? retryEditor : undefined}
      saveButton={saveButton}
      submit={submit}
      surface={surface}
      titleRef={titleRef}
    />
  );
}

function settledFlags(
  held: ClipView | undefined,
  loading: boolean,
  error: NotionError | undefined
): [boolean, boolean] {
  return held ? [false, false] : [loading, Boolean(error)];
}

export function NotionPane({
  clipIntent = null,
  clipTabId = null,
  direct = false,
  initialForm,
  isActive = true,
  navigate,
  notify,
  onBack,
  onDirtyChange,
  onEditForm,
  resumeTarget,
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
    (
      focus: NotionFocusTarget,
      edited?: { formId: string; section?: NotionEditSection }
    ) => {
      const proceed = () =>
        navigate("pane-notion", { focus, ...edited, surface: "options" });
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

  const clip = useNotionClip(
    runtime,
    surface,
    guardToken,
    direct,
    clipTabId,
    initialForm,
    resumeTarget
  );
  const { back, dirty, form, loadSelection, local, restart, view } = clip;
  const { destination, destinations, destinationLoading, returnFocus } = clip;
  const card = useHeldCard(view.screen === "loading");
  const holdCard = card.hold;
  const shown = card.held ?? view;
  const { destination: shownDestination, form: shownForm } = shownSelection(
    card.held,
    { destination, form },
    clip.chipView.options
  );
  const destinationState = clipDestinationState(
    local,
    shownDestination,
    ...settledFlags(card.held, destinationLoading, destinations.error)
  );
  const destinationName = displayDestinationLabel(shownDestination?.label);
  const details = destinationDetails(shownDestination);
  const saveTarget = clipSaveTarget(
    shownForm,
    shownDestination,
    local,
    clip.comparisons
  );
  const titleRef = useRef<HTMLInputElement | null>(null);
  const titleFocusPending = useRef(direct);
  const [headingFocus, bumpHeadingFocus] = useReducer(
    (count: number) => count + 1,
    0
  );
  const requestHeadingFocus = useCallback(() => {
    titleFocusPending.current = false;
    bumpHeadingFocus();
  }, []);
  const focusedHeading = useRef(0);
  useEffect(() => {
    dirtyRef.current = dirty;
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);
  useEffect(() => {
    if (initialForm) {
      requestHeadingFocus();
      loadSelection(initialForm);
    }
  }, [initialForm, loadSelection, requestHeadingFocus]);
  useEffect(() => {
    if (clipIntent) {
      titleFocusPending.current = true;
    }
  }, [clipIntent]);
  const chooseForm = useCallback(
    async (selected: NotionForm) => {
      loadSelection(selected);
      if (!(await rememberNotionForm(runtime, selected.id))) {
        notify.error(t("notionPane.lastFormNotRecorded"));
      }
    },
    [loadSelection, notify, runtime]
  );
  const selectFromList = useCallback(
    (selected: NotionForm) => {
      requestHeadingFocus();
      return chooseForm(selected);
    },
    [chooseForm, requestHeadingFocus]
  );
  const clipAgain = useCallback(() => {
    requestHeadingFocus();
    restart();
  }, [requestHeadingFocus, restart]);
  const handleBack = useCallback(() => {
    const leave = onBack ?? back;
    if (dirty) {
      confirm(leave);
    } else {
      leave();
    }
  }, [back, confirm, dirty, onBack]);
  const { editTarget } = clip;
  const editForm = useCallback(
    (section?: NotionEditSection) => {
      if (!form) {
        return;
      }
      if (!onEditForm) {
        goToOptions("notion-edit-form", { formId: form.id, section });
        return;
      }
      const proceed = () => onEditForm(form, editTarget(), section);
      if (dirty) {
        confirm(proceed);
      } else {
        proceed();
      }
    },
    [confirm, dirty, editTarget, form, goToOptions, onEditForm]
  );
  const editFromHeading = useCallback(() => editForm(), [editForm]);
  const switchTo = useCallback(
    (selected: NotionForm) => {
      holdCard(view);
      chooseForm(selected);
    },
    [chooseForm, holdCard, view]
  );
  const selectChip = useCallback(
    (selected: NotionForm) => {
      if (selected.id === form?.id) {
        return;
      }
      if (dirty) {
        confirm(() => switchTo(selected));
      } else {
        switchTo(selected);
      }
    },
    [confirm, dirty, form?.id, switchTo]
  );
  const { reselect, retrySelection } = clip;
  const reselectTarget = useCallback(() => {
    requestHeadingFocus();
    reselect();
  }, [requestHeadingFocus, reselect]);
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
  const { dismissExisting } = clip;
  const backToEditor = useCallback(() => {
    requestHeadingFocus();
    dismissExisting();
  }, [dismissExisting, requestHeadingFocus]);

  useEffect(() => {
    if (saved) {
      requestHeadingFocus();
    }
  }, [requestHeadingFocus, saved]);
  const { deciding } = clip;
  const { screen } = view;
  useEffect(() => {
    const heading = headingRef.current;
    if (isActive && heading && focusedHeading.current !== headingFocus) {
      focusedHeading.current = headingFocus;
      headingFocusTarget(heading).focus();
    }
  }, [deciding, headingFocus, isActive, local, screen]);
  useEffect(() => {
    const title = titleRef.current;
    if (!(isActive && titleFocusPending.current && title)) {
      return;
    }
    titleFocusPending.current = false;
    title.focus();
    title.setSelectionRange(title.value.length, title.value.length);
  }, [clipIntent, isActive, view]);
  useEffect(() => {
    if (isActive && !formId && returnFocus) {
      (
        rows.current.get(returnFocus.id) ??
        headingRef.current ??
        manageRef.current
      )?.focus();
    }
  }, [formId, isActive, returnFocus]);

  if (view.screen === "list") {
    if (initialForm) {
      return <ProgressStatus label={t("notionPane.loading")} standalone />;
    }
    return (
      <NotionFormList
        comparisonFailed={clip.comparisonFailed}
        comparisons={clip.comparisons}
        createForm={createForm}
        deciding={deciding}
        destinations={destinations}
        headingRef={headingRef}
        local={local}
        manageForms={manageForms}
        manageRef={manageRef}
        onSelect={selectFromList}
        openTokenSettings={openTokenSettings}
        registerRow={registerRow}
        retryLocal={clip.retryLocal}
      />
    );
  }
  if (view.screen === "saved") {
    return (
      <NotionSavedPage
        back={onBack ?? clipAgain}
        backLabel={t(onBack ? "notionPane.back" : "notionPane.clipAgain")}
        destination={[destinationName, details].filter(Boolean).join(" · ")}
        headingRef={headingRef}
        openPage={openPage}
        page={view.page}
        truncated={view.truncated}
      />
    );
  }

  return (
    <PaneCard ref={card.ref} style={card.style}>
      <NotionClipDestinationBlock
        assignment={saveTarget?.assignment}
        chips={clip.chipView.chips}
        comparisons={clip.chipView.comparisons}
        destinationName={destinationName}
        details={details}
        editDisabled={view.screen === "loading"}
        forms={local.status === "ready" ? local.forms : null}
        headingId={headingId}
        headingRef={headingRef}
        onEdit={editFromHeading}
        onOther={handleBack}
        onSelect={selectChip}
        options={clip.chipView.options}
        selectedId={form?.id}
        toOptionsList={Boolean(onBack)}
        view={view}
      />
      {card.held ? null : (
        <NotionClipLoadStatus
          onBack={onBack ?? back}
          onReselect={reselectTarget}
          view={view}
        />
      )}
      {view.screen === "load-error" ? (
        <NotionRecovery
          error={view.error}
          manageForms={manageForms}
          openTokenSettings={openTokenSettings}
          retry={retrySelection}
          retryLabel={
            view.error.kind === "tab-changed"
              ? t("notionPane.reselectTab")
              : undefined
          }
        />
      ) : null}
      <NotionHeldBody held={Boolean(card.held)}>
        {shown.screen === "editing" &&
        shown.error?.kind === "unknown-outcome" ? (
          <NotionUnknownOutcome
            active={shown}
            resolvedUrl={destination?.url}
            blocked={!clip.canSave}
            destinationName={destinationName}
            destinationRecovery={
              <NotionDestinationRecovery
                failure={destinations.error}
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
        {shown.screen === "editing" &&
        shown.error?.kind !== "unknown-outcome" ? (
          <NotionClipEditor
            active={shown}
            changed={clip.stale}
            content={clip.content}
            destinationFailure={destinations.error}
            destinationState={destinationState}
            dirty={dirty}
            hasForm={Boolean(clip.latest)}
            headingId={headingId}
            isActive={isActive}
            localUnavailable={local.status === "error"}
            changeInput={clip.changeInput}
            createOption={clip.createOption}
            dismissExisting={backToEditor}
            editForm={editForm}
            manageForms={manageForms}
            openExisting={openPage}
            openTokenSettings={openTokenSettings}
            refreshForm={clip.refreshForm}
            retryDestination={destinations.refresh}
            save={clip.save}
            saveAsNew={clip.saveAsNew}
            surface={surface}
            titleRef={titleRef}
          />
        ) : null}
      </NotionHeldBody>
      {confirmation}
    </PaneCard>
  );
}
