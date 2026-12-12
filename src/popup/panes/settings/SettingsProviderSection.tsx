import { useCallback } from "react";
import { RadioFieldset } from "@/components/shared/RadioFieldset";
import { t } from "@/i18n";
import { SettingsPaneCard } from "@/popup/panes/settings/SettingsPaneLayout";
import {
  type AiProvider,
  PROVIDER_CONFIGS,
  safeParseAiProvider,
} from "@/schemas/provider";

export type SettingsProviderSectionProps = {
  provider: AiProvider;
  disabled: boolean;
  changeProvider: (value: AiProvider) => Promise<void>;
};

export function SettingsProviderSection({
  provider,
  disabled,
  changeProvider,
}: SettingsProviderSectionProps): React.JSX.Element {
  const handleValueChange = useCallback(
    (value: string) => {
      const nextProvider = safeParseAiProvider(value);
      if (nextProvider) {
        return changeProvider(nextProvider);
      }
    },
    [changeProvider]
  );

  return (
    <SettingsPaneCard section="provider">
      <RadioFieldset
        disabled={disabled}
        groups={[
          {
            options: [
              { label: "OpenAI", value: "openai" },
              { label: PROVIDER_CONFIGS.chatgpt.label, value: "chatgpt" },
              { label: "Anthropic (Claude)", value: "anthropic" },
              { label: "z.ai", value: "zai" },
            ],
          },
        ]}
        legend={t("settings.provider")}
        name="aiProvider"
        onValueChange={handleValueChange}
        value={provider}
      />
    </SettingsPaneCard>
  );
}
