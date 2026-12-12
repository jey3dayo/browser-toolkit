import { useCallback, useLayoutEffect, useRef } from "react";
import { Button } from "@/components/shared/Button";
import { ProgressStatus } from "@/components/shared/ProgressStatus";
import { RadioFieldset } from "@/components/shared/RadioFieldset";
import { Hint } from "@/components/shared/Typography";
import { t } from "@/i18n";
import { SettingsPaneCard } from "@/popup/panes/settings/SettingsPaneLayout";
import type {
  ProviderChange,
  SettingsStatus,
} from "@/popup/panes/settings/useSettingsState";
import {
  AI_PROVIDERS,
  type AiProvider,
  PROVIDER_CONFIGS,
  safeParseAiProvider,
} from "@/schemas/provider";

export type SettingsProviderSectionProps = {
  provider: AiProvider;
  disabled: boolean;
  status: SettingsStatus;
  failure: ProviderChange | null;
  changeProvider: (value: AiProvider) => Promise<void>;
  reloadSettings: () => void;
};

const PROGRESS_LABELS = {
  loading: "settings.progress.loading",
  readingToken: "settings.progress.readingToken",
  savingProvider: "settings.progress.savingProvider",
} as const;

export function SettingsProviderSection({
  provider,
  disabled,
  status,
  failure,
  changeProvider,
  reloadSettings,
}: SettingsProviderSectionProps): React.JSX.Element {
  const radioGroup = useRef<HTMLDivElement>(null);
  const loadFailed = status === "loadFailed";
  const progress =
    status === "ready" || loadFailed ? undefined : t(PROGRESS_LABELS[status]);
  const error =
    failure &&
    t(
      failure.phase === "loading"
        ? "settings.errors.tokenLoadFailed"
        : "settings.errors.providerSaveFailed",
      {
        attempted: PROVIDER_CONFIGS[failure.provider].label,
        restored: PROVIDER_CONFIGS[provider].label,
      }
    );

  useLayoutEffect(() => {
    const group = radioGroup.current;
    if (failure && group?.contains(document.activeElement)) {
      group
        .querySelector<HTMLElement>('[role="radio"][aria-checked="true"]')
        ?.focus();
    }
  }, [failure]);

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
      <div aria-busy={progress !== undefined} ref={radioGroup}>
        <RadioFieldset
          disabled={disabled}
          groups={[
            {
              options: AI_PROVIDERS.map((value) => ({
                label: PROVIDER_CONFIGS[value].label,
                value,
              })),
            },
          ]}
          legend={t("settings.provider")}
          name="aiProvider"
          onValueChange={handleValueChange}
          value={provider}
        />
      </div>
      <div className="mbu-overlay-status" role="status">
        <ProgressStatus key={progress} label={progress} />
        {loadFailed || error ? (
          <Hint className="hint--danger">
            {loadFailed ? t("settings.errors.loadFailed") : error}
          </Hint>
        ) : null}
      </div>
      {loadFailed ? (
        <div>
          <Button onClick={reloadSettings} type="button" variant="outline">
            {t("settings.reload")}
          </Button>
        </div>
      ) : null}
    </SettingsPaneCard>
  );
}
