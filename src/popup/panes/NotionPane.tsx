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
import { ListItemRow } from "@/components/shared/ListItemRow";
import { ProgressStatus } from "@/components/shared/ProgressStatus";
import { TextOutput } from "@/components/shared/TextOutput";
import { Hint, PaneTitle } from "@/components/shared/Typography";
import { t } from "@/i18n";
import type { PaneNavigator, PaneSurface } from "@/popup/panes";
import { displayDestinationLabel } from "@/popup/panes/notion/destinationLabel";
import { NotionErrorNotice } from "@/popup/panes/notion/NotionErrorNotice";
import { NotionPropertyFields } from "@/popup/panes/notion/NotionPropertyFields";
import { canUseNotionUrlColumn } from "@/popup/panes/notion/notionClipInput";
import {
  type EditingClip,
  type LocalClipState,
  useNotionClip,
} from "@/popup/panes/notion/useNotionClip";
import type { PopupPaneBaseProps } from "@/popup/panes/types";
import {
  ensureNotionTokenConfigured,
  type TokenGuardDeps,
} from "@/popup/token_guard";
import {
  type NotionCreatedPage,
  type NotionCreatePageInput,
  NotionCreatePageSuccessSchema,
  type NotionError,
  type NotionForm,
} from "@/schemas/notion";

type NotionPaneProps = PopupPaneBaseProps & {
  isActive?: boolean;
  navigate: PaneNavigator;
  surface: PaneSurface;
};

type NotionFormRowProps = {
  form: NotionForm;
  onSelect: (form: NotionForm) => void;
  registerRow: (id: string, node: HTMLElement | null) => void;
};

function NotionFormRow({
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
      meta={displayDestinationLabel(form.destinationLabel)}
      title={form.name}
      actions={
        <Button
          aria-label={t("notionPane.chooseForm", { name: form.name })}
          className="notion-form-select"
          onClick={select}
          ref={attach}
          type="button"
        >
          <Icon aria-hidden="true" name="chevron-right" size={16} />
        </Button>
      }
    />
  );
}

type NotionListProps = {
  local: LocalClipState;
  manageRef: React.RefObject<HTMLElement | null>;
  manageForms: () => void;
  openTokenSettings: () => void;
  retryLocal: () => void;
} & Pick<NotionFormRowProps, "onSelect" | "registerRow">;

function NotionFormList({
  local,
  manageRef,
  manageForms,
  openTokenSettings,
  onSelect,
  registerRow,
  retryLocal,
}: NotionListProps): React.JSX.Element {
  if (local.status === "loading") {
    return <Hint role="status">{t("notionPane.loading")}</Hint>;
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
  if (!local.hasToken) {
    return (
      <PaneCard>
        <Hint>{t("notionPane.tokenMissing")}</Hint>
        <ButtonRow>
          <Button onClick={openTokenSettings} type="button" variant="primary">
            {t("notionPane.openSettings")}
          </Button>
        </ButtonRow>
      </PaneCard>
    );
  }
  return (
    <PaneCard>
      {local.forms.length === 0 ? (
        <Hint>{t("notionPane.empty")}</Hint>
      ) : (
        local.forms.map((form) => (
          <NotionFormRow
            key={form.id}
            form={form}
            onSelect={onSelect}
            registerRow={registerRow}
          />
        ))
      )}
      <ButtonRow>
        <Button
          onClick={manageForms}
          ref={manageRef}
          type="button"
          variant={local.forms.length ? "ghost" : "primary"}
        >
          {t(
            local.forms.length ? "notionPane.manage" : "notionPane.createForm"
          )}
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
          <Button onClick={manageForms} type="button" variant="ghost">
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

type NotionEditorProps = {
  active: EditingClip;
  changed: boolean;
  hasForm: boolean;
  headingId: string;
  isActive: boolean;
  localUnavailable: boolean;
  changeInput: (input: NotionCreatePageInput) => void;
  manageForms: () => void;
  openTokenSettings: () => void;
  refreshForm: () => void;
  save: () => void;
};

function editorIssue(
  active: EditingClip,
  changed: boolean,
  localUnavailable: boolean
): NotionError | undefined {
  if (active.error?.kind === "unknown-outcome") {
    return active.error;
  }
  if (changed) {
    return { kind: "stale-form" };
  }
  if (localUnavailable) {
    return { kind: "storage" };
  }
  if (!canUseNotionUrlColumn(active.draft)) {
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

function NotionEditor({
  active,
  changed,
  hasForm,
  headingId,
  isActive,
  localUnavailable,
  changeInput,
  manageForms,
  openTokenSettings,
  refreshForm,
  save,
}: NotionEditorProps): React.JSX.Element {
  const { busy, draft } = active;
  const blocked = changed || localUnavailable || !canUseNotionUrlColumn(draft);
  const error = editorIssue(active, changed, localUnavailable);
  const issueKind = error?.kind;
  const showRefresh =
    (changed && hasForm) ||
    issueKind === "not-found" ||
    issueKind === "forbidden" ||
    issueKind === "unavailable-destination" ||
    localUnavailable;

  const { saveButton, submit } = useNotionSaveFocus(
    save,
    Boolean(busy),
    Boolean(error),
    isActive
  );

  return (
    <Stack>
      {draft.tabHint ? (
        <Hint>{t(`notionPane.tab.${draft.tabHint}`)}</Hint>
      ) : null}
      <Form
        aria-labelledby={headingId}
        className="notion-editor"
        noValidate
        onFormSubmit={submit}
        variant="stack"
      >
        <NotionPropertyFields
          properties={draft.schema.properties}
          urlPropertyId={draft.form.urlPropertyId}
          disabled={Boolean(busy)}
          errors={active.fields}
          input={draft.input}
          onChange={changeInput}
          required
        />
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
      {draft.needsReview && !busy ? (
        <Hint role="status">{t("notionPane.reviewProperties")}</Hint>
      ) : null}
      {error && !busy ? (
        <NotionRecovery
          error={error}
          manageForms={manageForms}
          openTokenSettings={openTokenSettings}
          retry={showRefresh ? refreshForm : undefined}
          retryLabel={changed ? t("notionPane.reloadForm") : undefined}
        />
      ) : null}
    </Stack>
  );
}

export function NotionPane({
  isActive = true,
  navigate,
  notify,
  runtime,
  surface,
}: NotionPaneProps): React.JSX.Element {
  const headingId = useId();
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  const manageRef = useRef<HTMLElement | null>(null);
  const rows = useRef(new Map<string, HTMLElement>());
  const openTokenSettings = useCallback(
    () => navigate("pane-settings", { focus: "notion-token" }),
    [navigate]
  );
  const manageForms = useCallback(
    () => navigate("pane-settings", { focus: "notion-forms" }),
    [navigate]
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
      navigate,
      showNotification: showGuardNotification,
      storageLocalGet: runtime.storageLocalGet,
    });
    if (Result.isFailure(token)) {
      return token.error === "missing-token" ? "token-missing" : "storage";
    }
  }, [navigate, runtime, showGuardNotification]);

  const clip = useNotionClip(runtime, surface, guardToken);
  const { form, local, returnFocus, view } = clip;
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
    return (
      <NotionFormList
        local={local}
        manageForms={manageForms}
        manageRef={manageRef}
        onSelect={clip.loadSelection}
        openTokenSettings={openTokenSettings}
        registerRow={registerRow}
        retryLocal={clip.retryLocal}
      />
    );
  }
  if (view.screen === "saved") {
    return (
      <NotionSavedPage
        back={clip.back}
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
          {form?.name}
        </PaneTitle>
        <Button
          disabled={view.screen === "editing" && Boolean(view.busy)}
          onClick={clip.back}
          size="small"
          type="button"
          variant="ghost"
        >
          {t("notionPane.back")}
        </Button>
      </RowBetween>
      {view.screen === "loading" ? (
        <ProgressStatus label={t("notionPane.loading")} standalone />
      ) : null}
      {view.screen === "load-error" ? (
        <NotionRecovery
          error={view.error}
          manageForms={manageForms}
          openTokenSettings={openTokenSettings}
          retry={clip.retrySelection}
        />
      ) : null}
      {view.screen === "editing" ? (
        <NotionEditor
          active={view}
          changed={clip.stale}
          hasForm={Boolean(clip.latest)}
          headingId={headingId}
          isActive={isActive}
          localUnavailable={local.status === "error"}
          changeInput={clip.changeInput}
          manageForms={manageForms}
          openTokenSettings={openTokenSettings}
          refreshForm={clip.refreshForm}
          save={clip.save}
        />
      ) : null}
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
