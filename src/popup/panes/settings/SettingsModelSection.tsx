import { useCallback, useState } from "react";
import { Fieldset } from "@/components/shared/Fieldset";
import { Select, type SelectProps } from "@/components/shared/Select";
import { Hint } from "@/components/shared/Typography";
import { t } from "@/i18n";
import { SettingsPaneCard } from "@/popup/panes/settings/SettingsPaneLayout";
import type { AiProvider, PROVIDER_CONFIGS } from "@/schemas/provider";
import { ignoreRejection } from "@/utils/ignore_rejection";

export type SettingsModelSectionProps = {
  busy: boolean;
  disabled: boolean;
  locked: boolean;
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
  locked,
  provider,
  providerConfigs,
  model,
  saving,
  saveFailed,
  saveModel,
}: SettingsModelSectionProps): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const blocked = disabled || locked || saving;
  if (blocked && open) {
    setOpen(false);
  }
  const handleOpenChange = useCallback<
    NonNullable<SelectProps["onOpenChange"]>
  >(
    (nextOpen, details) => {
      if (nextOpen && blocked) {
        details.cancel();
      } else {
        setOpen(nextOpen);
      }
    },
    [blocked]
  );

  const handleValueChange = useCallback(
    (value: string | null): void => {
      if (value !== null) {
        setOpen(false);
        ignoreRejection(saveModel(value), "settings model save");
      }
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
          ariaDisabled={saving || locked || undefined}
          ariaLabel={t("settings.model")}
          disabled={disabled}
          name="aiModel"
          onOpenChange={handleOpenChange}
          onValueChange={handleValueChange}
          open={open && !blocked}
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
        {saving ? <span>{t("settings.progress.savingModel")}</span> : null}
        {saveFailed ? (
          <Hint className="hint--danger">
            {t("settings.errors.modelSaveFailed")}
          </Hint>
        ) : null}
      </div>
    </SettingsPaneCard>
  );
}
