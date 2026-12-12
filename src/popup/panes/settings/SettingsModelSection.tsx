import { useCallback, useEffect, useState } from "react";
import { Fieldset } from "@/components/shared/Fieldset";
import { ProgressStatus } from "@/components/shared/ProgressStatus";
import { Select, type SelectProps } from "@/components/shared/Select";
import { Hint } from "@/components/shared/Typography";
import { t } from "@/i18n";
import { SettingsPaneCard } from "@/popup/panes/settings/SettingsPaneLayout";
import type { AiProvider, PROVIDER_CONFIGS } from "@/schemas/provider";
import { ignoreRejection } from "@/utils/ignore_rejection";

export type SettingsModelSectionProps = {
  busy: boolean;
  disabled: boolean;
  provider: AiProvider;
  providerConfigs: typeof PROVIDER_CONFIGS;
  model: string | null;
  saving: boolean;
  saveFailed: boolean;
  saveModel: (value: string) => Promise<void>;
};

export function SettingsModelSection({
  busy,
  disabled,
  provider,
  providerConfigs,
  model,
  saving,
  saveFailed,
  saveModel,
}: SettingsModelSectionProps): React.JSX.Element {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (disabled) {
      setOpen(false);
    }
  }, [disabled]);
  const handleOpenChange = useCallback<
    NonNullable<SelectProps["onOpenChange"]>
  >(
    (nextOpen, details) => {
      if (nextOpen && (disabled || saving)) {
        details.cancel();
        return;
      }
      setOpen(nextOpen);
    },
    [disabled, saving]
  );

  const handleValueChange = useCallback(
    (value: string | null) => {
      if (value === null) {
        return;
      }
      setOpen(false);
      ignoreRejection(saveModel(value), "settings model save");
    },
    [saveModel]
  );

  return (
    <SettingsPaneCard section="model">
      <Fieldset
        aria-busy={busy || saving}
        legend={t("settings.model")}
        spacing="stack"
      >
        <Select
          ariaDisabled={saving || undefined}
          ariaLabel={t("settings.model")}
          disabled={disabled}
          name="aiModel"
          onOpenChange={handleOpenChange}
          onValueChange={handleValueChange}
          open={open && !disabled && !saving}
          options={
            model === null
              ? [{ label: t("settings.modelUnknown"), value: null }]
              : providerConfigs[provider].models.map((option) => ({
                  label: option,
                  value: option,
                }))
          }
          triggerTestId="ai-model"
          value={model}
          variant="token"
        />
      </Fieldset>
      <div className="settings-operation-status" role="status">
        <ProgressStatus
          label={saving ? t("settings.progress.savingModel") : undefined}
        />
        {saveFailed ? (
          <Hint className="hint--danger">
            {t("settings.errors.modelSaveFailed")}
          </Hint>
        ) : null}
      </div>
    </SettingsPaneCard>
  );
}
