import { useCallback } from "react";
import { Button } from "@/components/shared/Button";
import { Field } from "@/components/shared/Field";
import { Fieldset } from "@/components/shared/Fieldset";
import { Form } from "@/components/shared/Form";
import { ButtonRow } from "@/components/shared/Layout";
import { Textarea } from "@/components/shared/Textarea";
import { t } from "@/i18n";
import { SettingsPaneCard } from "@/popup/panes/settings/SettingsPaneLayout";
import { ignoreRejection } from "@/utils/ignore_rejection";

export type SettingsPromptSectionProps = {
  disabled: boolean;
  writePending: boolean;
  customPrompt: string;
  setCustomPrompt: (value: string) => void;
  promptInputId: string;
  savePrompt: () => Promise<void>;
  clearPrompt: () => Promise<void>;
};

export function SettingsPromptSection({
  disabled,
  writePending,
  customPrompt,
  setCustomPrompt,
  promptInputId,
  savePrompt,
  clearPrompt,
}: SettingsPromptSectionProps): React.JSX.Element {
  const handleFormSubmit = useCallback(
    () => ignoreRejection(savePrompt(), "save AI settings prompt"),
    [savePrompt]
  );
  const handleClearPrompt = useCallback(
    () => ignoreRejection(clearPrompt(), "clear AI settings prompt"),
    [clearPrompt]
  );
  const handlePromptChange = useCallback(
    (event: React.ChangeEvent<HTMLTextAreaElement>) =>
      setCustomPrompt(event.currentTarget.value),
    [setCustomPrompt]
  );

  return (
    <SettingsPaneCard section="prompt">
      <Form onFormSubmit={handleFormSubmit} variant="stack">
        <Fieldset legend={t("settings.customPromptLegend")} spacing="stack">
          <Field htmlFor={promptInputId} label={t("settings.customPrompt")}>
            <Textarea
              data-testid="custom-prompt"
              disabled={disabled}
              id={promptInputId}
              name="aiCustomPrompt"
              onChange={handlePromptChange}
              rows={3}
              value={customPrompt}
              variant="prompt"
            />
          </Field>
        </Fieldset>

        <ButtonRow>
          <Button
            aria-disabled={writePending || undefined}
            data-testid="prompt-save"
            disabled={disabled}
            onClick={writePending ? undefined : handleFormSubmit}
            type="button"
            variant="primary"
          >
            {t("common.save")}
          </Button>
          <Button
            aria-disabled={writePending || undefined}
            data-testid="prompt-clear"
            disabled={disabled}
            onClick={writePending ? undefined : handleClearPrompt}
            type="button"
            variant="danger"
          >
            {t("common.delete")}
          </Button>
        </ButtonRow>
      </Form>
    </SettingsPaneCard>
  );
}
