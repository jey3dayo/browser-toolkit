import { useEffect, useRef } from "react";
import { Accordion } from "@/components/shared/Accordion";
import { PaneCard } from "@/components/shared/Layout";
import { Hint } from "@/components/shared/Typography";
import { t } from "@/i18n";
import { DebugSection } from "@/popup/panes/debug/DebugSection";
import { SettingsChatGptAccountSection } from "@/popup/panes/settings/SettingsChatGptAccountSection";
import { SettingsModelSection } from "@/popup/panes/settings/SettingsModelSection";
import { SettingsPaneOverview } from "@/popup/panes/settings/SettingsPaneLayout";
import { SettingsPromptSection } from "@/popup/panes/settings/SettingsPromptSection";
import { SettingsProviderSection } from "@/popup/panes/settings/SettingsProviderSection";
import { SettingsThemeSection } from "@/popup/panes/settings/SettingsThemeSection";
import { SettingsTokenSection } from "@/popup/panes/settings/SettingsTokenSection";
import { useSettingsState } from "@/popup/panes/settings/useSettingsState";
import type { PopupPaneBaseProps } from "@/popup/panes/types";
import { PROVIDER_CONFIGS } from "@/schemas/provider";

export type SettingsPaneProps = PopupPaneBaseProps & {
  tokenFocusRequest?: { target: "token" } | null;
};

export function SettingsPane(props: SettingsPaneProps): React.JSX.Element {
  const { tokenFocusRequest } = props;
  const tokenInputRef = useRef<HTMLInputElement | null>(null);
  const pendingTokenFocus = useRef(false);
  const state = useSettingsState({
    notify: props.notify,
    runtime: props.runtime,
  });
  const { aiControlsDisabled, authProvider } = state;

  useEffect(() => {
    pendingTokenFocus.current = !!tokenFocusRequest;
    if (!tokenFocusRequest) {
      return;
    }
    const cancel = (event: FocusEvent) => {
      if (event.target !== tokenInputRef.current) {
        pendingTokenFocus.current = false;
      }
    };
    document.addEventListener("focusin", cancel);
    return () => document.removeEventListener("focusin", cancel);
  }, [tokenFocusRequest]);

  useEffect(() => {
    if (
      !(tokenFocusRequest && pendingTokenFocus.current) ||
      aiControlsDisabled
    ) {
      return;
    }
    pendingTokenFocus.current = false;
    if (authProvider !== "chatgpt") {
      tokenInputRef.current?.focus();
    }
  }, [aiControlsDisabled, authProvider, tokenFocusRequest]);

  const settingsBusy =
    state.settingsStatus === "loading" ||
    state.settingsStatus === "readingToken" ||
    state.settingsStatus === "savingProvider";

  return (
    <PaneCard className="settings-surface settings-pane">
      <SettingsPaneOverview>
        <Hint>{t("settings.description")}</Hint>
      </SettingsPaneOverview>

      <SettingsProviderSection
        changeProvider={state.changeProvider}
        disabled={state.providerSelectionDisabled}
        failure={state.providerFailure}
        provider={state.provider}
        reloadSettings={state.reloadSettings}
        status={state.settingsStatus}
      />

      {authProvider === "chatgpt" ? (
        <SettingsChatGptAccountSection
          busy={settingsBusy}
          disabled={state.aiControlsDisabled}
          notify={props.notify}
          runtime={props.runtime}
        />
      ) : (
        <SettingsTokenSection
          busy={settingsBusy}
          clearToken={state.clearToken}
          disabled={state.aiControlsDisabled}
          provider={authProvider}
          providerConfigs={PROVIDER_CONFIGS}
          saveToken={state.saveToken}
          setShowToken={state.setShowToken}
          setToken={state.setToken}
          showToken={state.showToken}
          testToken={state.testToken}
          token={state.token}
          tokenInputId={state.tokenInputId}
          tokenInputRef={tokenInputRef}
        />
      )}

      <SettingsModelSection
        busy={settingsBusy || state.modelSaving}
        disabled={state.aiControlsDisabled || state.modelSaving}
        model={state.model}
        provider={state.provider}
        providerConfigs={PROVIDER_CONFIGS}
        saveModel={state.saveModel}
      />

      <SettingsPromptSection
        clearPrompt={state.clearPrompt}
        customPrompt={state.customPrompt}
        promptInputId={state.promptInputId}
        savePrompt={state.savePrompt}
        setCustomPrompt={state.setCustomPrompt}
      />

      <SettingsThemeSection
        saveTheme={state.saveTheme}
        setTheme={state.setTheme}
        theme={state.theme}
      />

      <section className="settings-pane-card">
        <Accordion
          defaultOpen={false}
          itemValue="debug"
          title={t("settings.debugSection")}
        >
          <DebugSection notify={props.notify} runtime={props.runtime} />
        </Accordion>
      </section>
    </PaneCard>
  );
}
