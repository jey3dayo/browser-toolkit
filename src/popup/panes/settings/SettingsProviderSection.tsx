import { useCallback, useLayoutEffect } from "react";
import { Button } from "@/components/shared/Button";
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
  isApiKeyProvider,
  PROVIDER_CONFIGS,
  safeParseAiProvider,
} from "@/schemas/provider";

export type SettingsProviderSectionProps = {
  provider: AiProvider;
  disabled: boolean;
  status: SettingsStatus;
  failure: ProviderChange | null;
  groupRef: React.RefObject<HTMLDivElement | null>;
  providerMismatch: boolean;
  modelReloadRequired: boolean;
  reloadButtonRef: React.RefObject<HTMLElement | null>;
  reloadDisabled: boolean;
  reloading: boolean;
  selectionKnown: boolean;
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
  groupRef,
  providerMismatch,
  modelReloadRequired,
  reloadButtonRef,
  reloadDisabled,
  reloading,
  selectionKnown,
  changeProvider,
  reloadSettings,
}: SettingsProviderSectionProps): React.JSX.Element {
  const loadFailed = status === "loadFailed";
  const progress =
    status === "ready" || loadFailed
      ? undefined
      : t(PROGRESS_LABELS[status], {
          provider: PROVIDER_CONFIGS[provider].label,
        });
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
    const group = groupRef.current;
    if (failure && group?.contains(document.activeElement)) {
      group
        .querySelector<HTMLElement>('[role="radio"][aria-checked="true"]')
        ?.focus();
    }
  }, [failure, groupRef]);

  const reloadReason = providerMismatch
    ? t("settings.errors.providerMismatch")
    : t("settings.errors.modelReloadRequired");
  const reloadMessage = isApiKeyProvider(provider)
    ? `${reloadReason} ${t("settings.errors.reloadDiscardsToken")}`
    : reloadReason;
  const recoveryMessage = loadFailed
    ? t("settings.errors.loadFailed")
    : [error, modelReloadRequired && !reloading ? reloadMessage : undefined]
        .filter(Boolean)
        .join(" ");

  const handleValueChange = useCallback(
    (value: string) => {
      const nextProvider = safeParseAiProvider(value);
      if (nextProvider && !disabled && !providerMismatch) {
        return changeProvider(nextProvider);
      }
    },
    [changeProvider, disabled, providerMismatch]
  );

  return (
    <SettingsPaneCard section="provider">
      <div
        aria-busy={status === "loading" || status === "savingProvider"}
        aria-disabled={providerMismatch || undefined}
        ref={groupRef}
      >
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
          value={selectionKnown ? provider : ""}
        />
      </div>
      <div className="settings-provider-status">
        <div className="settings-operation-status" role="status">
          {progress ? <span>{progress}</span> : null}
          {recoveryMessage ? (
            <Hint className="hint--danger">{recoveryMessage}</Hint>
          ) : null}
        </div>
        {loadFailed || reloading || modelReloadRequired ? (
          <Button
            aria-disabled={reloadDisabled || undefined}
            onClick={reloadDisabled ? undefined : reloadSettings}
            ref={reloadButtonRef}
            type="button"
            variant="outline"
          >
            {t("settings.reload")}
          </Button>
        ) : null}
      </div>
    </SettingsPaneCard>
  );
}
