import { useCallback, useEffect, useRef, useState } from "react";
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
import { SettingsTransferSection } from "@/popup/panes/settings/SettingsTransferSection";
import { useSettingsState } from "@/popup/panes/settings/useSettingsState";
import { useSettingsTransfer } from "@/popup/panes/settings/useSettingsTransfer";
import type { PopupPaneBaseProps } from "@/popup/panes/types";
import { PROVIDER_CONFIGS } from "@/schemas/provider";

export type SettingsPaneProps = PopupPaneBaseProps & {
  tokenFocusRequest?: { target: "token" } | null;
};

export function SettingsPane(props: SettingsPaneProps): React.JSX.Element {
  const { tokenFocusRequest } = props;
  const tokenInputRef = useRef<HTMLInputElement | null>(null);
  const reloadButtonRef = useRef<HTMLElement | null>(null);
  const providerGroupRef = useRef<HTMLDivElement | null>(null);
  const pendingFocus = useRef<"auth" | "provider" | null>(null);
  const [accountAction, setAccountAction] = useState<HTMLElement | null>(null);
  const state = useSettingsState({
    notify: props.notify,
    runtime: props.runtime,
  });
  const {
    aiControlsDisabled,
    authProvider,
    modelReloadRequired,
    reloadSettings,
    settingsStatus,
  } = state;
  const transfer = useSettingsTransfer({
    notify: props.notify,
    onImported: state.resetSettings,
    // 編集中の値は残したまま、途中で届いた変更通知による不一致表示を解消する
    onImportFailed: state.reloadAfterFailedImport,
    runtime: props.runtime,
  });
  const importing = transfer.state.phase === "importing";

  useEffect(() => {
    pendingFocus.current = tokenFocusRequest ? "auth" : null;
  }, [tokenFocusRequest]);

  useEffect(() => {
    const cancel = (event: FocusEvent) => {
      if (
        event.target !== reloadButtonRef.current &&
        event.target !== document.body
      ) {
        pendingFocus.current = null;
      }
    };
    document.addEventListener("focusin", cancel);
    return () => document.removeEventListener("focusin", cancel);
  }, []);

  const handleReload = useCallback(() => {
    if (document.activeElement === reloadButtonRef.current) {
      pendingFocus.current ??= modelReloadRequired ? "auth" : "provider";
    }
    reloadSettings();
  }, [modelReloadRequired, reloadSettings]);

  useEffect(() => {
    if (!pendingFocus.current) {
      return;
    }
    if (settingsStatus === "loadFailed") {
      reloadButtonRef.current?.focus();
      return;
    }
    if (aiControlsDisabled) {
      return;
    }
    const authAction =
      authProvider === "chatgpt" ? accountAction : tokenInputRef.current;
    const target =
      pendingFocus.current === "provider"
        ? providerGroupRef.current?.querySelector<HTMLElement>(
            '[role="radio"][aria-checked="true"]'
          )
        : authAction;
    if (target) {
      target.focus();
      if (document.activeElement === target) {
        pendingFocus.current = null;
      }
    }
  }, [
    accountAction,
    aiControlsDisabled,
    authProvider,
    settingsStatus,
    tokenFocusRequest,
  ]);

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
        disabled={importing || state.providerSelectionDisabled}
        failure={state.providerFailure}
        groupRef={providerGroupRef}
        modelReloadRequired={modelReloadRequired}
        provider={state.provider}
        providerMismatch={state.providerMismatch}
        reloadButtonRef={reloadButtonRef}
        reloadDisabled={
          importing ||
          settingsBusy ||
          state.modelSaving ||
          state.settingsWritePending
        }
        reloadSettings={handleReload}
        reloading={state.reloadingSettings}
        selectionKnown={!state.settingsUnavailable}
        status={state.settingsStatus}
      />

      {authProvider === "chatgpt" ? (
        <SettingsChatGptAccountSection
          actionRef={setAccountAction}
          busy={settingsBusy}
          connection={state.connection}
          disabled={importing || state.aiControlsDisabled}
          notify={props.notify}
          onAuthChange={state.discardConnection}
          runtime={props.runtime}
          testConnection={state.testToken}
          testDisabled={importing || state.testDisabled}
        />
      ) : (
        <SettingsTokenSection
          busy={settingsBusy}
          clearToken={state.clearToken}
          connection={state.connection}
          disabled={importing || state.aiControlsDisabled}
          provider={authProvider}
          providerConfigs={PROVIDER_CONFIGS}
          providerKnown={!(state.settingsUnavailable || settingsBusy)}
          saveToken={state.saveToken}
          setShowToken={state.setShowToken}
          setToken={state.setToken}
          showToken={state.showToken}
          testToken={state.testToken}
          testDisabled={importing || state.testDisabled}
          token={state.token}
          tokenInputId={state.tokenInputId}
          tokenInputRef={tokenInputRef}
          writeDisabled={importing || state.providerMismatch}
          writePending={state.tokenWritePending}
        />
      )}

      <SettingsModelSection
        busy={settingsBusy}
        disabled={importing || state.aiControlsDisabled}
        locked={modelReloadRequired}
        model={state.model}
        provider={state.provider}
        providerConfigs={PROVIDER_CONFIGS}
        saveModel={state.saveModel}
        saveFailed={state.modelSaveFailed}
        saving={state.modelSaving}
      />

      <SettingsPromptSection
        clearPrompt={state.clearPrompt}
        customPrompt={state.customPrompt}
        disabled={importing || state.settingsUnavailable}
        promptInputId={state.promptInputId}
        savePrompt={state.savePrompt}
        setCustomPrompt={state.setCustomPrompt}
        writePending={state.promptWritePending}
      />

      <SettingsThemeSection
        disabled={importing || state.settingsUnavailable}
        saveTheme={state.saveTheme}
        theme={state.theme}
      />

      <SettingsTransferSection
        hasUnsavedEdits={state.hasUnsavedEdits}
        transfer={transfer}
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
