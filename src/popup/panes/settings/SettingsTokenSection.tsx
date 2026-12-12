import { useCallback } from "react";
import { Icon } from "@/components/icon";
import { Button } from "@/components/shared/Button";
import { Field } from "@/components/shared/Field";
import { Fieldset } from "@/components/shared/Fieldset";
import { Form } from "@/components/shared/Form";
import { Input, InputWithIcon } from "@/components/shared/Input";
import { Toggle } from "@/components/shared/Toggle";
import { t } from "@/i18n";
import {
  SettingsConnectionStatus,
  SettingsPaneCard,
  SettingsTokenActionRow,
} from "@/popup/panes/settings/SettingsPaneLayout";
import type { ConnectionTest } from "@/popup/panes/settings/useSettingsState";
import type { AiProvider, PROVIDER_CONFIGS } from "@/schemas/provider";
import { ignoreRejection } from "@/utils/ignore_rejection";

export type SettingsTokenSectionProps = {
  busy: boolean;
  disabled: boolean;
  testDisabled: boolean;
  writeDisabled: boolean;
  writePending: boolean;
  connection: ConnectionTest;
  provider: AiProvider;
  providerConfigs: typeof PROVIDER_CONFIGS;
  providerKnown: boolean;
  token: string;
  setToken: (value: string) => void;
  showToken: boolean;
  setShowToken: (value: boolean) => void;
  tokenInputId: string;
  tokenInputRef: React.RefObject<HTMLInputElement | null>;
  saveToken: () => Promise<void>;
  clearToken: () => Promise<void>;
  testToken: () => Promise<void>;
};

export function SettingsTokenSection({
  busy,
  disabled,
  testDisabled,
  writeDisabled,
  writePending,
  connection,
  provider,
  providerConfigs,
  providerKnown,
  token,
  setToken,
  showToken,
  setShowToken,
  tokenInputId,
  tokenInputRef,
  saveToken,
  clearToken,
  testToken,
}: SettingsTokenSectionProps): React.JSX.Element {
  const testRunning = connection.status === "running";
  const visibilityLabel = t(
    showToken ? "settings.hideToken" : "settings.showToken"
  );
  const handleSaveToken = useCallback(
    () => ignoreRejection(saveToken(), "save AI settings token"),
    [saveToken]
  );
  const handleTestToken = useCallback(
    () => ignoreRejection(testToken(), "test AI settings connection"),
    [testToken]
  );
  const handleClearToken = useCallback(
    () => ignoreRejection(clearToken(), "clear AI settings token"),
    [clearToken]
  );

  return (
    <SettingsPaneCard busy={busy} section="token">
      <Form onFormSubmit={handleSaveToken} variant="stack">
        <Fieldset
          legend={
            providerKnown
              ? t("settings.apiToken", {
                  provider: providerConfigs[provider].label,
                })
              : t("settings.apiTokenGeneric")
          }
          spacing="stack"
        >
          <Field htmlFor={tokenInputId} label={t("settings.token")}>
            <InputWithIcon>
              <Input
                data-testid="ai-token"
                disabled={disabled}
                id={tokenInputId}
                onValueChange={setToken}
                ref={tokenInputRef}
                type={showToken ? "text" : "password"}
                value={token}
                variant="token"
                withIcon
              />
              <Toggle
                aria-controls={tokenInputId}
                aria-label={visibilityLabel}
                data-testid="token-visible"
                disabled={disabled}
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
        </Fieldset>

        <SettingsTokenActionRow
          data-testid="token-primary-actions"
          tone="primary"
        >
          <Button
            aria-disabled={writePending || undefined}
            data-testid="token-save"
            disabled={disabled || writeDisabled}
            onClick={writePending ? undefined : handleSaveToken}
            type="button"
            variant="primary"
          >
            {t("common.save")}
          </Button>
          <Button
            aria-disabled={testRunning || undefined}
            data-testid="token-test"
            disabled={disabled || (testDisabled && !testRunning)}
            onClick={testRunning ? undefined : handleTestToken}
            type="button"
            variant="outline"
          >
            {t("settings.testToken")}
          </Button>
          <SettingsTokenActionRow
            data-testid="token-danger-actions"
            tone="danger"
          >
            <Button
              aria-disabled={writePending || undefined}
              data-testid="token-clear"
              disabled={disabled || writeDisabled}
              onClick={writePending ? undefined : handleClearToken}
              type="button"
              variant="danger"
            >
              {t("common.delete")}
            </Button>
          </SettingsTokenActionRow>
        </SettingsTokenActionRow>
        <SettingsConnectionStatus connection={connection} />
      </Form>
    </SettingsPaneCard>
  );
}
