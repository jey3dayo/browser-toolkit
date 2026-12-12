import {
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useReducer,
  useRef,
} from "react";
import { is } from "valibot";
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
} from "@/popup/panes/notion/destinationLabel";
import { NotionClipEditor } from "@/popup/panes/notion/NotionClipEditor";
import {
  headingFocusTarget,
  NotionClipDestinationBlock,
} from "@/popup/panes/notion/NotionClipHeading";
import { NotionFormList } from "@/popup/panes/notion/NotionFormList";
import { NotionHeldBody } from "@/popup/panes/notion/NotionHeldBody";
import {
  NotionClipLoadStatus,
  NotionDestinationRecovery,
  NotionRecovery,
} from "@/popup/panes/notion/NotionRecovery";
import { NotionSavedPage } from "@/popup/panes/notion/NotionSavedPage";
import { NotionUnknownOutcome } from "@/popup/panes/notion/NotionUnknownOutcome";
import {
  clipDestinationState,
  clipSaveTarget,
  settledFlags,
} from "@/popup/panes/notion/notionClipDestination";
import type {
  ClipTarget,
  ClipView,
} from "@/popup/panes/notion/notionClipState";
import { rememberNotionForm } from "@/popup/panes/notion/notionLocalState";
import { shownSelection, useHeldCard } from "@/popup/panes/notion/useHeldCard";
import { useNotionClip } from "@/popup/panes/notion/useNotionClip";
import { useNotionConfirmation } from "@/popup/panes/notion/useNotionConfirmation";
import { useNotionTokenGuard } from "@/popup/panes/notion/useNotionTokenGuard";
import type { PopupPaneBaseProps } from "@/popup/panes/types";
import {
  type NotionCreatedPage,
  NotionCreatePageSuccessSchema,
  type NotionForm,
} from "@/schemas/notion";

export type NotionClipNavigationGuard = (
  proceed: () => void,
  returnTo?: HTMLElement
) => void;

type NotionPaneProps = PopupPaneBaseProps & {
  clipIntent?: HomeFocusRequest | null;
  clipTabId?: number | null;
  direct?: boolean;
  headingLevel?: 1 | 2;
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
  navigationGuard?: React.RefObject<NotionClipNavigationGuard | null>;
  surface: PaneSurface;
};

type RefreshFocus = "review" | "conflict";

function useRefocusAfterRefresh({
  headingRef,
  refresh,
  requestHeadingFocus,
  shown,
  editorFocusPending,
}: {
  headingRef: React.RefObject<HTMLHeadingElement | null>;
  shown: ClipView;
  refresh: () => Promise<boolean>;
  requestHeadingFocus: (target?: RefreshFocus) => void;
  editorFocusPending: React.RefObject<boolean | RefreshFocus>;
}) {
  const leavesExisting = shown.screen === "editing" && Boolean(shown.existing);
  const reloadsConflict =
    shown.screen === "editing" &&
    !shown.existing &&
    shown.error?.kind === "conflict";
  return useCallback(async () => {
    const headingHidden =
      headingRef.current?.classList.contains("mbu-visually-hidden") ?? false;
    const focusTitle = leavesExisting && headingHidden;
    if (focusTitle) {
      editorFocusPending.current = true;
    }
    const refreshed = await refresh();
    if (!refreshed) {
      if (focusTitle) {
        editorFocusPending.current = false;
      } else if (reloadsConflict && document.activeElement === document.body) {
        requestHeadingFocus("conflict");
      }
    } else if (reloadsConflict) {
      requestHeadingFocus("review");
    } else if (leavesExisting && !focusTitle) {
      requestHeadingFocus();
    }
  }, [
    editorFocusPending,
    headingRef,
    leavesExisting,
    refresh,
    reloadsConflict,
    requestHeadingFocus,
  ]);
}

export function NotionPane({
  clipIntent = null,
  clipTabId = null,
  direct = false,
  headingLevel = 2,
  initialForm,
  isActive = true,
  navigate,
  notify,
  onBack,
  onDirtyChange,
  onEditForm,
  resumeTarget,
  runtime,
  navigationGuard,
  surface,
}: NotionPaneProps): React.JSX.Element {
  const headingId = useId();
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  const manageRef = useRef<HTMLElement | null>(null);
  const rows = useRef(new Map<string, HTMLElement>());
  const draftChangesRef = useRef(false);
  const { confirm, confirmation } = useNotionConfirmation();
  const goToOptions = useCallback(
    (
      focus: NotionFocusTarget,
      edited?: { formId: string; section?: NotionEditSection }
    ) => {
      const proceed = () =>
        navigate("pane-notion", { focus, ...edited, surface: "options" });
      if (surface === "popup" && draftChangesRef.current) {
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
  const guardToken = useNotionTokenGuard({
    notify,
    openTokenSettings,
    runtime,
  });

  const clip = useNotionClip(
    runtime,
    surface,
    guardToken,
    direct,
    clipTabId,
    initialForm,
    resumeTarget
  );
  const { back, form, loadSelection, local, restart, view } = clip;
  const { hasDraftChanges, saving } = clip;
  useImperativeHandle(
    navigationGuard,
    (): NotionClipNavigationGuard => (proceed, returnTo) => {
      if (saving) {
        notify.info(t("notionPane.settingsWhileSaving"));
      } else if (hasDraftChanges) {
        confirm(proceed, undefined, returnTo);
      } else {
        proceed();
      }
    },
    [confirm, hasDraftChanges, notify, saving]
  );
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
  const editorFocusPending = useRef<boolean | RefreshFocus>(direct);
  const [headingFocus, bumpHeadingFocus] = useReducer(
    (count: number) => count + 1,
    0
  );
  const requestHeadingFocus = useCallback(
    (target: false | RefreshFocus = false) => {
      editorFocusPending.current = target;
      bumpHeadingFocus();
    },
    []
  );
  const focusedHeading = useRef(0);
  useEffect(() => {
    draftChangesRef.current = hasDraftChanges;
    onDirtyChange?.(hasDraftChanges);
  }, [hasDraftChanges, onDirtyChange]);
  useEffect(() => {
    if (initialForm) {
      requestHeadingFocus();
      loadSelection(initialForm);
    }
  }, [initialForm, loadSelection, requestHeadingFocus]);
  useEffect(() => {
    if (clipIntent) {
      editorFocusPending.current = true;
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
    if (hasDraftChanges) {
      confirm(leave);
    } else {
      leave();
    }
  }, [back, confirm, hasDraftChanges, onBack]);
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
      if (hasDraftChanges) {
        confirm(proceed);
      } else {
        proceed();
      }
    },
    [confirm, editTarget, form, goToOptions, hasDraftChanges, onEditForm]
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
      if (hasDraftChanges) {
        confirm(() => switchTo(selected));
      } else {
        switchTo(selected);
      }
    },
    [confirm, form?.id, hasDraftChanges, switchTo]
  );
  const { reselect, retrySelection } = clip;
  const reselectTarget = useCallback(() => {
    requestHeadingFocus();
    reselect();
  }, [requestHeadingFocus, reselect]);
  const reselectFromEditor = useCallback(
    (returnTo: HTMLElement) => {
      if (hasDraftChanges) {
        confirm(reselectTarget, undefined, returnTo);
      } else {
        reselectTarget();
      }
    },
    [confirm, hasDraftChanges, reselectTarget]
  );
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
  const {
    dismissExisting,
    overwrite: overwriteExisting,
    refreshForm: refreshClipForm,
  } = clip;
  const refreshForm = useRefocusAfterRefresh({
    editorFocusPending,
    headingRef,
    refresh: refreshClipForm,
    requestHeadingFocus,
    shown,
  });
  const overwrite = useCallback(async () => {
    if (await overwriteExisting()) {
      requestHeadingFocus();
    }
  }, [overwriteExisting, requestHeadingFocus]);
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
      headingFocusTarget(heading, editorFocusPending.current).focus();
    }
  }, [deciding, headingFocus, isActive, local, screen]);
  useEffect(() => {
    const title = titleRef.current;
    if (!(isActive && editorFocusPending.current === true && title)) {
      return;
    }
    editorFocusPending.current = false;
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
        headingLevel={headingLevel}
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
        headingLevel={headingLevel}
        headingRef={headingRef}
        openPage={openPage}
        overwritten={view.overwritten}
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
        destinationIcon={shownDestination?.icon}
        destinationName={destinationName}
        details={details}
        editDisabled={view.screen === "loading"}
        forms={local.status === "ready" ? local.forms : null}
        headingId={headingId}
        headingLevel={headingLevel}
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
        shown.error?.kind === "unknown-outcome" &&
        !shown.existing ? (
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
        (shown.error?.kind !== "unknown-outcome" || shown.existing) ? (
          <NotionClipEditor
            active={shown}
            changed={clip.stale}
            content={{ ...clip.content, reselect: reselectFromEditor }}
            destinationFailure={destinations.error}
            destinationState={destinationState}
            destinationUrl={destination?.url}
            dirty={clip.inputChanged}
            hasForm={Boolean(clip.latest)}
            headingId={headingId}
            isActive={isActive}
            localUnavailable={local.status === "error"}
            changeInput={clip.changeInput}
            createOption={clip.createOption}
            dismissExisting={backToEditor}
            editForm={editForm}
            manageForms={manageForms}
            openDestination={runtime.openUrl}
            openExisting={openPage}
            openTokenSettings={openTokenSettings}
            overwrite={overwrite}
            refreshForm={refreshForm}
            retryDestination={destinations.refresh}
            save={clip.save}
            surface={surface}
            titleRef={titleRef}
          />
        ) : null}
      </NotionHeldBody>
      {confirmation}
    </PaneCard>
  );
}
