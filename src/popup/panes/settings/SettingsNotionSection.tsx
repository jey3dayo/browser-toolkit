import { Result } from "@praha/byethrow";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Icon } from "@/components/icon";
import { Button } from "@/components/shared/Button";
import { Field } from "@/components/shared/Field";
import { Form } from "@/components/shared/Form";
import { Input, InputWithIcon } from "@/components/shared/Input";
import { ButtonRow, RowBetween, Stack } from "@/components/shared/Layout";
import { ListItemRow } from "@/components/shared/ListItemRow";
import { Toggle } from "@/components/shared/Toggle";
import { Hint, PaneSubtitle, PaneTitle } from "@/components/shared/Typography";
import { t } from "@/i18n";
import { displayDestinationLabel } from "@/popup/panes/notion/destinationLabel";
import { NotionErrorNotice } from "@/popup/panes/notion/NotionErrorNotice";
import { NotionFormEditor } from "@/popup/panes/notion/NotionFormEditor";
import { sendNotionRequest } from "@/popup/panes/notion/notionRuntime";
import {
  SettingsPaneCard,
  SettingsTokenActionRow,
} from "@/popup/panes/settings/SettingsPaneLayout";
import { useNotionSettings } from "@/popup/panes/settings/useNotionSettings";
import type { PopupRuntime } from "@/popup/runtime";
import type { NotionError, NotionForm } from "@/schemas/notion";

type NotionSettings = ReturnType<typeof useNotionSettings>;
type SettingsNotionSectionProps = {
  runtime: PopupRuntime;
  tokenInputRef?: React.RefObject<HTMLInputElement | null>;
  formsRef?: React.RefObject<HTMLElement | null>;
};

function NotionTokenSettings({
  state,
  tokenInputRef,
}: {
  state: NotionSettings;
  tokenInputRef?: React.RefObject<HTMLInputElement | null>;
}): React.JSX.Element {
  const id = useId();
  const [showToken, setShowToken] = useState(false);
  const visibilityLabel = t(
    showToken ? "settings.hideToken" : "settings.showToken"
  );
  const readOnly = state.local.status !== "ready" || state.writing;
  const { clearToken, saveToken, testConnection } = state;
  const save = useCallback(() => {
    saveToken();
  }, [saveToken]);
  const clear = useCallback(() => {
    clearToken();
  }, [clearToken]);
  const test = useCallback(() => {
    testConnection();
  }, [testConnection]);

  return (
    <Form onFormSubmit={save} variant="stack">
      <Field htmlFor={id} label={t("settings.notion.token")}>
        <InputWithIcon>
          <Input
            autoComplete="off"
            data-testid="notion-token"
            id={id}
            onValueChange={state.changeToken}
            readOnly={readOnly}
            ref={tokenInputRef}
            type={showToken ? "text" : "password"}
            value={state.token}
            variant="token"
            withIcon
          />
          <Toggle
            aria-controls={id}
            aria-label={visibilityLabel}
            onPressedChange={setShowToken}
            pressed={showToken}
            title={visibilityLabel}
            type="button"
            variant="icon"
          >
            <Icon
              aria-hidden="true"
              name={showToken ? "eye-off" : "eye"}
              size={16}
            />
          </Toggle>
        </InputWithIcon>
      </Field>
      <SettingsTokenActionRow tone="primary">
        <Button
          disabled={readOnly || !state.token.trim() || !state.tokenDirty}
          size="small"
          type="submit"
          variant="primary"
        >
          {t("common.save")}
        </Button>
        <Button
          disabled={
            readOnly ||
            !state.savedToken ||
            state.tokenDirty ||
            state.connection.status === "testing"
          }
          onClick={test}
          size="small"
          type="button"
          variant="ghost"
        >
          {t("settings.notion.testConnection")}
        </Button>
        <SettingsTokenActionRow tone="danger">
          <Button
            disabled={readOnly || state.savedToken === ""}
            onClick={clear}
            size="small"
            type="button"
            variant="danger"
          >
            {t("common.delete")}
          </Button>
        </SettingsTokenActionRow>
      </SettingsTokenActionRow>
      {state.tokenDirty ? <Hint>{t("settings.notion.saveFirst")}</Hint> : null}
      {state.local.status === "ready" && state.savedToken === null ? (
        <NotionErrorNotice error={{ kind: "storage" }} />
      ) : null}
      {state.tokenWriteStatus === "failed" ? (
        <Hint role="alert">{t("settings.notion.tokenWriteFailed")}</Hint>
      ) : null}
      {state.tokenWriteStatus === "saved" ||
      state.tokenWriteStatus === "deleted" ? (
        <Hint role="status">
          {t(
            state.tokenWriteStatus === "saved"
              ? "settings.success.saved"
              : "settings.success.deleted"
          )}
        </Hint>
      ) : null}
      <NotionConnectionFeedback connection={state.connection} />
    </Form>
  );
}

function NotionConnectionFeedback({
  connection,
}: {
  connection: NotionSettings["connection"];
}): React.JSX.Element | null {
  if (connection.status === "testing") {
    return <Hint role="status">{t("settings.notion.connecting")}</Hint>;
  }
  if (connection.status !== "done") {
    return null;
  }
  if (Result.isFailure(connection.result)) {
    return <NotionErrorNotice error={connection.result.error} />;
  }
  const { name } = connection.result.value;
  return (
    <Hint role="status">
      {name
        ? t("settings.notion.connected", { name })
        : t("settings.notion.connectedWithoutName")}
    </Hint>
  );
}

type Editor = { type: "new" } | { type: "edit"; form: NotionForm };
type ReturnFocus = { formId?: string };

function NotionFormsSettings({
  state,
  runtime,
  formsRef,
}: {
  state: NotionSettings;
  runtime: PopupRuntime;
  formsRef?: React.RefObject<HTMLElement | null>;
}): React.JSX.Element {
  const id = useId();
  const newButton = useRef<HTMLButtonElement | null>(null);
  const rowButtons = useRef(new Map<string, HTMLElement>());
  const cancelDeleteButton = useRef<HTMLButtonElement | null>(null);
  const deletePending = useRef<boolean>(false);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [pendingDeletion, setPendingDeletion] = useState<NotionForm | null>(
    null
  );
  const [deleting, setDeleting] = useState(false);
  const [deletionError, setDeletionError] = useState<NotionError | null>(null);
  const [returnFocus, setReturnFocus] = useState<ReturnFocus | null>(null);
  const { forms, reload, setForms } = state;
  const hasToken = Boolean(state.savedToken);

  useEffect(() => {
    if (pendingDeletion) {
      cancelDeleteButton.current?.focus();
    }
  }, [pendingDeletion]);

  useEffect(() => {
    if (returnFocus && !editor && !pendingDeletion) {
      const target = returnFocus.formId
        ? rowButtons.current.get(returnFocus.formId)
        : null;
      (target ?? newButton.current)?.focus();
    }
  }, [editor, pendingDeletion, returnFocus]);

  const editedForm = editor?.type === "edit" ? editor.form : undefined;
  const stale = Boolean(
    editedForm &&
      forms?.find((form) => form.id === editedForm.id)?.revision !==
        editedForm.revision
  );

  const closeEditor = useCallback((formId?: string): void => {
    setEditor(null);
    setReturnFocus({ formId });
  }, []);

  const reloadEditor = useCallback(async () => {
    const loaded = await reload();
    if (loaded.status !== "ready" || !loaded.forms) {
      return;
    }
    const next = loaded.forms.find((form) => form.id === editedForm?.id);
    if (next) {
      setEditor({ form: next, type: "edit" });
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
    if (!form) {
      return;
    }
    if (deletePending.current) {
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
  }, [forms, pendingDeletion, runtime, setForms]);

  const openNewEditor = useCallback(() => {
    if (hasToken) {
      setEditor({ type: "new" });
    }
  }, [hasToken]);
  const editForm = useCallback(
    (form: NotionForm) => setEditor({ form, type: "edit" }),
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
    () => closeEditor(editedForm?.id),
    [closeEditor, editedForm?.id]
  );
  const finishEditing = useCallback(
    (updated: NotionForm[], focusId: string) => {
      setForms(updated);
      closeEditor(focusId);
    },
    [closeEditor, setForms]
  );

  return (
    <section
      aria-labelledby={id}
      className="stack-sm"
      data-testid="notion-forms"
      ref={formsRef}
      tabIndex={-1}
    >
      <RowBetween>
        <PaneSubtitle id={id}>{t("settings.notion.forms")}</PaneSubtitle>
        {!editor && forms ? (
          <Button
            aria-disabled={!hasToken}
            disabled={Boolean(pendingDeletion)}
            onClick={openNewEditor}
            ref={newButton}
            size="small"
            type="button"
            variant="primary"
          >
            {t("settings.notion.newForm")}
          </Button>
        ) : null}
      </RowBetween>
      {state.local.status === "ready" && !forms ? (
        <NotionErrorNotice error={{ kind: "storage" }} />
      ) : null}
      {!editor &&
      state.local.status === "ready" &&
      !hasToken &&
      state.savedToken !== null ? (
        <Hint>{t("notionPane.tokenMissing")}</Hint>
      ) : null}
      {editor ? (
        <NotionFormEditor
          key={editedForm ? `${editedForm.id}-${editedForm.revision}` : "new"}
          form={editedForm}
          onCancel={cancelEditing}
          onReload={reloadEditor}
          onSaved={finishEditing}
          runtime={runtime}
          stale={stale}
        />
      ) : null}
      {!editor && forms?.length === 0 ? (
        <Hint>{t("settings.notion.emptyForms")}</Hint>
      ) : null}
      {editor
        ? null
        : forms?.map((form) => (
            <NotionFormRow
              activeDeletion={pendingDeletion?.id === form.id}
              form={form}
              key={form.id}
              locked={Boolean(pendingDeletion)}
              onEdit={editForm}
              onRequestDeletion={setPendingDeletion}
              registerRow={registerRow}
            />
          ))}
      {pendingDeletion ? (
        <Stack spacing="small">
          <Hint>
            {t("settings.notion.deleteConfirm", { name: pendingDeletion.name })}
          </Hint>
          {deletionError ? <NotionErrorNotice error={deletionError} /> : null}
          <ButtonRow>
            <Button
              disabled={deleting}
              onClick={deleteForm}
              size="small"
              type="button"
              variant="danger"
            >
              {t("common.delete")}
            </Button>
            <Button
              disabled={deleting}
              onClick={closeDelete}
              ref={cancelDeleteButton}
              size="small"
              type="button"
              variant="ghost"
            >
              {t("settings.notion.cancel")}
            </Button>
          </ButtonRow>
        </Stack>
      ) : null}
    </section>
  );
}

type NotionFormRowProps = {
  activeDeletion: boolean;
  form: NotionForm;
  locked: boolean;
  onEdit: (form: NotionForm) => void;
  onRequestDeletion: (form: NotionForm) => void;
  registerRow: (formId: string, button: HTMLElement | null) => void;
};

function NotionFormRow({
  activeDeletion,
  form,
  locked,
  onEdit,
  onRequestDeletion,
  registerRow,
}: NotionFormRowProps): React.JSX.Element {
  const edit = useCallback(() => onEdit(form), [form, onEdit]);
  const requestDeletion = useCallback(
    () => onRequestDeletion(form),
    [form, onRequestDeletion]
  );
  const setButtonRef = useCallback(
    (button: HTMLElement | null) => registerRow(form.id, button),
    [form.id, registerRow]
  );

  return (
    <ListItemRow
      meta={displayDestinationLabel(form.destinationLabel)}
      title={form.name}
      actions={
        <>
          <Button
            aria-label={t("settings.notion.editForm", { name: form.name })}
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
            aria-label={t("settings.notion.deleteForm", { name: form.name })}
            aria-expanded={activeDeletion}
            disabled={locked}
            onClick={requestDeletion}
            size="small"
            type="button"
            variant="danger"
          >
            {t("common.delete")}
          </Button>
        </>
      }
    />
  );
}

export function SettingsNotionSection({
  formsRef,
  runtime,
  tokenInputRef,
}: SettingsNotionSectionProps): React.JSX.Element {
  const state = useNotionSettings(runtime);
  return (
    <SettingsPaneCard section="notion">
      <Stack spacing="default">
        <PaneTitle>{t("settings.notion.heading")}</PaneTitle>
        {state.local.status === "loading" ? (
          <Hint role="status">{t("notionPane.loading")}</Hint>
        ) : null}
        {state.local.status === "error" ? (
          <Stack spacing="small">
            <NotionErrorNotice error={{ kind: "storage" }} />
            <ButtonRow>
              <Button
                onClick={state.reload}
                size="small"
                type="button"
                variant="ghost"
              >
                {t("notionPane.retry")}
              </Button>
            </ButtonRow>
          </Stack>
        ) : null}
        <NotionTokenSettings state={state} tokenInputRef={tokenInputRef} />
        <NotionFormsSettings
          formsRef={formsRef}
          runtime={runtime}
          state={state}
        />
      </Stack>
    </SettingsPaneCard>
  );
}
