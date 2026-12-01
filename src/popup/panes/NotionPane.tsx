import { Result } from "@praha/byethrow";
import { useCallback, useEffect, useId, useRef } from "react";
import { is } from "valibot";
import { Icon } from "@/components/icon";
import { Button } from "@/components/shared/Button";
import { Form } from "@/components/shared/Form";
import {
  ButtonRow,
  PaneCard,
  RowBetween,
  Stack,
} from "@/components/shared/Layout";
import { ListItemRow, ListItemRowText } from "@/components/shared/ListItemRow";
import { ProgressStatus } from "@/components/shared/ProgressStatus";
import { TextOutput } from "@/components/shared/TextOutput";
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
  formDestinationLabel,
  formDestinationSummary,
} from "@/popup/panes/notion/destinationLabel";
import { NotionErrorNotice } from "@/popup/panes/notion/NotionErrorNotice";
import { NotionPropertyFields } from "@/popup/panes/notion/NotionPropertyFields";
import { NotionUnknownOutcome } from "@/popup/panes/notion/NotionUnknownOutcome";
import {
  canUseNotionUrlColumn,
  type NotionTabInput,
} from "@/popup/panes/notion/notionClipInput";
import {
  type EditingClip,
  type LocalClipState,
  useNotionClip,
} from "@/popup/panes/notion/useNotionClip";
import { useNotionConfirmation } from "@/popup/panes/notion/useNotionConfirmation";
import type { useNotionDestinations } from "@/popup/panes/notion/useNotionDestinations";
import {
  type NotionFormComparison,
  useNotionFormComparisons,
} from "@/popup/panes/notion/useNotionFormComparisons";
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

import { notionDestinationId } from "@/utils/notion_destination";

type NotionPaneProps = PopupPaneBaseProps & {
  initialForm?: NotionForm;
  isActive?: boolean;
  onBack?: () => void;
  onDirtyChange?: (dirty: boolean) => void;
  navigate: PaneNavigator;
  surface: PaneSurface;
};

type NotionFormRowProps = {
  comparison?: NotionFormComparison;
  destination: NotionDatabaseOption;
  form: NotionForm;
  onSelect: (form: NotionForm) => void;
  registerRow: (id: string, node: HTMLElement | null) => void;
};

function NotionFormRow({
  comparison,
  destination,
  form,
  onSelect,
  registerRow,
}: NotionFormRowProps): React.JSX.Element {
  const select = useCallback(() => onSelect(form), [form, onSelect]);
  const attach = useCallback(
    (node: HTMLElement | null) => registerRow(form.id, node),
    [form.id, registerRow]
  );
  return (
    <ListItemRow
      className="notion-form-row"
      actions={
        <Button
          aria-label={t("notionPane.chooseForm", {
            name: formDestinationLabel(destination, form, comparison?.text),
          })}
          className="notion-form-select"
          disabled={comparison?.blocked}
          onClick={select}
          ref={attach}
          type="button"
        >
          <Icon aria-hidden="true" name="chevron-right" size={16} />
        </Button>
      }
    >
      <ListItemRowText title={destination.label} />
      <Hint>{formDestinationSummary(destination, form, comparison?.text)}</Hint>
    </ListItemRow>
  );
}

type NotionListProps = {
  runtime: PopupPaneBaseProps["runtime"];
  local: LocalClipState;
  destinations: ReturnType<typeof useNotionDestinations>;
  createForm: () => void;
  manageRef: React.RefObject<HTMLElement | null>;
  manageForms: () => void;
  openTokenSettings: () => void;
  retryLocal: () => void;
} & Pick<NotionFormRowProps, "onSelect" | "registerRow">;

function NotionFormList({
  local,
  destinations,
  createForm,
  manageRef,
  manageForms,
  openTokenSettings,
  onSelect,
  registerRow,
  retryLocal,
  runtime,
}: NotionListProps): React.JSX.Element {
  const { comparisons, failed } = useNotionFormComparisons(
    runtime,
    local.status === "ready" ? local.forms : null,
    destinations.options
  );
  if (local.status === "loading") {
    return <ProgressStatus label={t("notionPane.loading")} standalone />;
  }
  if (local.status !== "ready") {
    return (
      <PaneCard>
        <NotionErrorNotice error={{ kind: "storage" }} />
        <ButtonRow>
          <Button onClick={retryLocal} type="button" variant="ghost">
            {t("notionPane.retry")}
          </Button>
        </ButtonRow>
      </PaneCard>
    );
  }
  if (!local.token) {
    return (
      <PaneCard>
        <Hint>{t("notionPane.tokenMissing")}</Hint>
        {local.forms.length ? (
          <Hint>{t("notionPane.unresolvedForms")}</Hint>
        ) : null}
        <ButtonRow>
          <Button onClick={openTokenSettings} type="button" variant="primary">
            {t("notionPane.openSettings")}
          </Button>
          {local.forms.length ? (
            <Button
              onClick={manageForms}
              ref={manageRef}
              type="button"
              variant="ghost"
            >
              {t("notionPane.manage")}
            </Button>
          ) : null}
        </ButtonRow>
      </PaneCard>
    );
  }
  const resolved = local.forms.flatMap((form) => {
    const destination = destinations.options?.get(notionDestinationId(form));
    return destination ? [{ destination, form }] : [];
  });
  return (
    <PaneCard>
      {local.forms.length === 0 ? <Hint>{t("notionPane.empty")}</Hint> : null}
      {destinations.loading ? (
        <ProgressStatus label={t("notionPane.loading")} standalone />
      ) : null}
      {resolved.map(({ destination, form }) => (
        <NotionFormRow
          key={form.id}
          comparison={comparisons.get(form.id)}
          destination={destination}
          form={form}
          onSelect={onSelect}
          registerRow={registerRow}
        />
      ))}
      {!destinations.loading && resolved.length < local.forms.length ? (
        <Hint role="status">{t("notionPane.unresolvedForms")}</Hint>
      ) : null}
      <ButtonRow>
        {failed ? (
          <Button onClick={destinations.refresh} type="button" variant="ghost">
            {t("settings.notion.refresh")}
          </Button>
        ) : null}
        <Button
          onClick={createForm}
          type="button"
          variant={local.forms.length ? "ghost" : "primary"}
        >
          {t("notionPane.createForm")}
        </Button>
        <Button
          onClick={manageForms}
          ref={manageRef}
          type="button"
          variant="ghost"
        >
          {t("notionPane.manage")}
        </Button>
      </ButtonRow>
    </PaneCard>
  );
}

type RecoveryProps = {
  error: NotionError;
  manageForms: () => void;
  openTokenSettings: () => void;
  retry?: () => void;
  retryLabel?: string;
};

function NotionRecovery({
  error,
  manageForms,
  openTokenSettings,
  retry,
  retryLabel,
}: RecoveryProps): React.JSX.Element {
  const settings =
    error.kind === "token-missing" || error.kind === "unauthorized";
  const manages =
    error.kind === "stale-form" ||
    error.kind === "forbidden" ||
    error.kind === "not-found" ||
    error.kind === "unavailable-destination";
  return (
    <Stack spacing="small">
      <NotionErrorNotice error={error} />
      <ButtonRow>
        {settings ? (
          <Button onClick={openTokenSettings} type="button" variant="primary">
            {t("notionPane.openSettings")}
          </Button>
        ) : null}
        {manages ? (
          <Button
            onClick={manageForms}
            type="button"
            variant={settings ? "ghost" : "primary"}
          >
            {t("notionPane.manage")}
          </Button>
        ) : null}
        {retry ? (
          <Button
            onClick={retry}
            type="button"
            variant={settings || manages ? "ghost" : "primary"}
          >
            {retryLabel ?? t("notionPane.retry")}
          </Button>
        ) : null}
      </ButtonRow>
    </Stack>
  );
}

type DestinationState =
  | "loading"
  | "unavailable"
  | "token-missing"
  | "resolved";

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

function NotionDestinationRecovery({
  state,
  ...actions
}: Omit<RecoveryProps, "error"> & { state: DestinationState }) {
  switch (state) {
    case "loading":
      return <ProgressStatus label={t("notionPane.loading")} standalone />;
    case "unavailable":
      return (
        <NotionRecovery
          error={{ kind: "unavailable-destination" }}
          {...actions}
        />
      );
    case "token-missing":
      return (
        <NotionRecovery
          error={{ kind: "token-missing" }}
          {...actions}
          retry={undefined}
        />
      );
    default:
      return null;
  }
}

type NotionEditorProps = {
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

function NotionClipOrigin({
  saving,
  surface,
  tab,
}: {
  saving: boolean;
  surface: PaneSurface;
  tab: NotionTabInput;
}): React.JSX.Element {
  return (
    <>
      {tab.hint ? <Hint>{t(`notionPane.tab.${tab.hint}`)}</Hint> : null}
      {surface === "options" && tab.url ? (
        <Stack spacing="small" className="notion-tab-source">
          <Hint>{tab.title}</Hint>
          <Hint>{tab.url}</Hint>
        </Stack>
      ) : null}
      {surface === "popup" ? (
        <Hint>
          {t(
            saving
              ? "notionPane.savingWhenClosed"
              : "notionPane.draftWhenClosed"
          )}
        </Hint>
      ) : null}
    </>
  );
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

function notionPreviewMessages(
  draft: EditingClip["draft"]
): Map<string, string> {
  const messages = new Map<string, string>();
  const values = new Map(
    draft.input.values.map(({ propertyId, value }) => [propertyId, value])
  );
  for (const [id, missing] of draft.missing) {
    const value = values.get(id);
    if (
      value === undefined ||
      value === "" ||
      (Array.isArray(value) && value.length === 0)
    ) {
      messages.set(id, t(`notionPane.missingField.${missing}`));
    }
  }
  for (const [id, { kind }] of draft.review) {
    messages.set(
      id,
      t(
        kind === "column"
          ? "notionPane.fieldReview.column"
          : "notionPane.fieldReview.choice"
      )
    );
  }
  return messages;
}

function NotionUnavailableFields({
  draft,
}: {
  draft: EditingClip["draft"];
}): React.JSX.Element {
  const unavailable = [...draft.review].filter(
    ([id]) => !draft.schema.properties.some((property) => property.id === id)
  );
  return (
    <>
      {unavailable.map(([id, { name }]) => (
        <Hint key={id} role="status">
          {name
            ? `${name} · ${t("notionPane.fieldReview.column")}`
            : t("notionPane.fieldReview.unavailable")}
        </Hint>
      ))}
    </>
  );
}

function NotionEditor({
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
}: NotionEditorProps): React.JSX.Element {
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
    <Stack>
      <NotionClipOrigin
        saving={busy?.kind === "save"}
        surface={surface}
        tab={draft.tab}
      />
      <Form
        aria-labelledby={headingId}
        className="notion-editor notion-editor-inputs"
        noValidate
        onFormSubmit={submit}
        variant="stack"
      >
        <NotionPropertyFields
          assignedIds={
            new Set(
              draft.form.fieldSources?.map(({ propertyId }) => propertyId)
            )
          }
          cover={draft.form.coverSource}
          coverMissing={draft.coverMissing}
          messages={notionPreviewMessages(draft)}
          properties={draft.schema.properties}
          urlPropertyId={draft.form.urlPropertyId}
          disabled={Boolean(busy)}
          errors={active.fields}
          input={draft.input}
          onChange={changeInput}
          required
        />
        <Hint>{t("notionPane.bodyOmitted")}</Hint>
        <NotionUnavailableFields draft={draft} />
        <div className="notion-editor-footer">
          <div className="notion-editor-status">
            <ProgressStatus
              label={
                busy
                  ? t(
                      busy.kind === "save"
                        ? "notionPane.saving"
                        : "notionPane.loading"
                    )
                  : undefined
              }
              standalone
              startedAt={busy?.startedAt}
            />
          </div>
          <Button
            aria-disabled={Boolean(busy) || blocked}
            className="notion-save-button"
            ref={saveButton}
            type="submit"
            variant="primary"
          >
            {t(busy?.kind === "save" ? "notionPane.saving" : "common.save")}
          </Button>
        </div>
      </Form>
      {draft.review.size > 0 && !busy ? (
        <Hint role="status">{t("notionPane.reviewProperties")}</Hint>
      ) : null}
      {destinationState === "loading" && !busy ? (
        <Hint role="status">{t("notionPane.loading")}</Hint>
      ) : null}
      {error && !busy ? (
        <NotionRecovery
          error={error}
          manageForms={manageForms}
          openTokenSettings={openTokenSettings}
          retry={showRefresh ? retryEditor : undefined}
          retryLabel={changed ? t("notionPane.reloadForm") : undefined}
        />
      ) : null}
    </Stack>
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
        <NotionEditor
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

function NotionSavedPage({
  back,
  headingRef,
  openPage,
  page,
}: {
  back: () => void;
  headingRef: React.RefObject<HTMLHeadingElement | null>;
  openPage: (page: NotionCreatedPage) => void;
  page: NotionCreatedPage;
}): React.JSX.Element {
  const open = useCallback(() => openPage(page), [openPage, page]);
  return (
    <PaneCard>
      <PaneTitle ref={headingRef} tabIndex={-1}>
        {t("notionPane.saved")}
      </PaneTitle>
      <TextOutput>{page.url}</TextOutput>
      <ButtonRow>
        <Button onClick={open} type="button" variant="primary">
          {t("notionPane.openPage")}
        </Button>
        <Button onClick={back} type="button" variant="ghost">
          {t("notionPane.back")}
        </Button>
      </ButtonRow>
    </PaneCard>
  );
}
