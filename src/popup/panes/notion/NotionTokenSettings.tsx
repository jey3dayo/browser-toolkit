import { Result } from "@praha/byethrow";
import { useCallback, useId, useState } from "react";
import { Icon } from "@/components/icon";
import { Button } from "@/components/shared/Button";
import { Field } from "@/components/shared/Field";
import { Form } from "@/components/shared/Form";
import { Input, InputWithIcon } from "@/components/shared/Input";
import { ProgressStatus } from "@/components/shared/ProgressStatus";
import { Toggle } from "@/components/shared/Toggle";
import { Hint } from "@/components/shared/Typography";
import { t } from "@/i18n";
import { NotionErrorNotice } from "@/popup/panes/notion/NotionErrorNotice";
import type { useNotionSettings } from "@/popup/panes/notion/useNotionSettings";
import { SettingsTokenActionRow } from "@/popup/panes/settings/SettingsPaneLayout";

type NotionSettings = ReturnType<typeof useNotionSettings>;

export function NotionTokenSettings({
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
          type="button"
          variant="outline"
        >
          {t("settings.notion.testConnection")}
        </Button>
        <SettingsTokenActionRow tone="danger">
          <Button
            disabled={readOnly || state.savedToken === ""}
            onClick={clear}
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
    return (
      <ProgressStatus label={t("settings.notion.connecting")} standalone />
    );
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
