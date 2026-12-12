import { useCallback } from "react";
import { Fieldset } from "@/components/shared/Fieldset";
import { Select } from "@/components/shared/Select";
import { t } from "@/i18n";
import { SettingsPaneCard } from "@/popup/panes/settings/SettingsPaneLayout";
import type { AiProvider, PROVIDER_CONFIGS } from "@/schemas/provider";

export type SettingsModelSectionProps = {
  busy: boolean;
  disabled: boolean;
  provider: AiProvider;
  providerConfigs: typeof PROVIDER_CONFIGS;
  model: string;
  saveModel: (value: string) => Promise<void>;
};

export function SettingsModelSection({
  busy,
  disabled,
  provider,
  providerConfigs,
  model,
  saveModel,
}: SettingsModelSectionProps): React.JSX.Element {
  const handleValueChange = useCallback(
    async (value: string | null) => {
      if (value === null) {
        return;
      }
      await saveModel(value);
    },
    [saveModel]
  );

  return (
    <SettingsPaneCard busy={busy} section="model">
      <Fieldset legend={t("settings.model")} spacing="stack">
        <Select
          ariaLabel={t("settings.model")}
          disabled={disabled}
          name="aiModel"
          onValueChange={handleValueChange}
          options={providerConfigs[provider].models.map((option) => ({
            label: option,
            value: option,
          }))}
          triggerTestId="ai-model"
          value={model}
          variant="token"
        />
      </Fieldset>
    </SettingsPaneCard>
  );
}
