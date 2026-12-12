import { Result } from "@praha/byethrow";
import { useEffect, useId, useRef, useState } from "react";
import { getAiProviderTokenKey } from "@/ai/provider-token";
import { DEFAULT_OPENAI_MODEL } from "@/constants/models";
import { t } from "@/i18n";
import { isTestAiTokenResponse } from "@/popup/panes/settings/isTestAiTokenResponse";
import type { PopupPaneBaseProps } from "@/popup/panes/types";
import type {
  PopupRuntime,
  TestAiTokenRequest,
  TestAiTokenResponse,
} from "@/popup/runtime";
import {
  type AiProvider,
  isApiKeyProvider,
  normalizeAiModel,
  PROVIDER_CONFIGS,
  safeParseAiProvider,
} from "@/schemas/provider";
import type { LocalStorageData } from "@/storage/types";
import { applyTheme, isTheme, type Theme } from "@/ui/theme";
import { debugLog } from "@/utils/debug_log";
import { formatErrorLog } from "@/utils/errors";

export type UseSettingsState = {
  provider: AiProvider;
  changeProvider: (value: AiProvider) => Promise<void>;
  providerSelectionDisabled: boolean;
  aiControlsDisabled: boolean;
  token: string;
  setToken: (value: string) => void;
  showToken: boolean;
  setShowToken: (value: boolean) => void;
  customPrompt: string;
  setCustomPrompt: (value: string) => void;
  model: string;
  theme: Theme;
  setTheme: (value: Theme) => void;
  tokenInputId: string;
  promptInputId: string;
  saveToken: () => Promise<void>;
  clearToken: () => Promise<void>;
  testToken: () => Promise<void>;
  savePrompt: () => Promise<void>;
  clearPrompt: () => Promise<void>;
  saveModel: (value: string) => Promise<void>;
  saveTheme: (value: Theme) => Promise<void>;
};

type ProviderChange = {
  phase: "loading" | "saving";
  provider: AiProvider;
};

async function loadProviderToken(
  runtime: PopupRuntime,
  provider: AiProvider
): Result.ResultAsync<string, string> {
  if (!isApiKeyProvider(provider)) {
    return Result.succeed("");
  }
  const key = getAiProviderTokenKey(provider);
  const loaded = await runtime.storageLocalGet([key]);
  if (Result.isFailure(loaded)) {
    return loaded;
  }
  const value = loaded.value[key];
  return Result.succeed(typeof value === "string" ? value : "");
}

export function useSettingsState(params: PopupPaneBaseProps): UseSettingsState {
  const { runtime, notify } = params;
  const [{ provider, model, token }, setAiSettings] = useState<{
    provider: AiProvider;
    model: string;
    token: string;
  }>({
    model: DEFAULT_OPENAI_MODEL,
    provider: "openai",
    token: "",
  });
  const [showToken, setShowToken] = useState(false);
  const [customPrompt, setCustomPrompt] = useState("");
  const [theme, setTheme] = useState<Theme>("auto");
  const [loadedRuntime, setLoadedRuntime] = useState<typeof runtime | null>(
    null
  );
  const loadingSettings = loadedRuntime !== runtime;
  const [providerChange, setProviderChange] = useState<ProviderChange | null>(
    null
  );
  const currentChange = useRef<ProviderChange | null>(null);
  const tokenInputId = useId();
  const promptInputId = useId();

  const updateProviderChange = (change: ProviderChange | null): void => {
    currentChange.current = change;
    setProviderChange(change);
  };

  const saveLocalString = async (
    key: keyof LocalStorageData,
    value: string
  ): Promise<void> => {
    const payload: Record<string, string> = {};
    payload[key] = value;
    const saved = await runtime.storageLocalSet(payload);
    if (Result.isSuccess(saved)) {
      notify.success(t("settings.success.saved"));
      return;
    }
    notify.error(t("settings.errors.saveFailed"));
  };

  const clearLocalString = async (
    keys: (keyof LocalStorageData)[] | keyof LocalStorageData,
    onCleared: () => void
  ): Promise<void> => {
    const removed = await runtime.storageLocalRemove(keys);
    if (Result.isSuccess(removed)) {
      onCleared();
      notify.success(t("settings.success.deleted"));
      return;
    }
    notify.error(t("settings.errors.deleteFailed"));
  };

  useEffect(() => {
    let cancelled = false;

    const loadSettings = async (): Promise<void> => {
      const loaded = await runtime.storageLocalGet([
        "aiProvider",
        "aiModel",
        "aiCustomPrompt",
        "openaiApiToken",
        "anthropicApiToken",
        "zaiApiToken",
        "openaiCustomPrompt",
        "openaiModel",
        "theme",
      ]);
      if (Result.isFailure(loaded) || cancelled) {
        return;
      }
      const raw: Partial<LocalStorageData> = loaded.value;

      const resolvedProvider = safeParseAiProvider(raw.aiProvider) ?? "openai";

      const tokenValue = isApiKeyProvider(resolvedProvider)
        ? raw[getAiProviderTokenKey(resolvedProvider)]
        : undefined;
      setAiSettings({
        model: normalizeAiModel(
          resolvedProvider,
          raw.aiModel ?? raw.openaiModel
        ),
        provider: resolvedProvider,
        token: typeof tokenValue === "string" ? tokenValue : "",
      });

      setCustomPrompt(raw.aiCustomPrompt ?? raw.openaiCustomPrompt ?? "");

      const resolvedTheme: Theme = isTheme(raw.theme) ? raw.theme : "auto";
      setTheme(resolvedTheme);
      applyTheme(resolvedTheme, document);
    };

    const reportLoadFailure = async (error: unknown): Promise<void> => {
      try {
        await debugLog(
          "SettingsPane.useEffect[props.runtime]",
          "failed",
          { error: formatErrorLog("", {}, error) },
          "error"
        );
      } catch {}
    };

    loadSettings()
      .catch(reportLoadFailure)
      .finally(() => {
        if (!cancelled) {
          setProviderChange(null);
          setLoadedRuntime(runtime);
        }
      });

    return () => {
      cancelled = true;
      currentChange.current = null;
    };
  }, [runtime]);

  const changeProvider = async (nextProvider: AiProvider): Promise<void> => {
    if (loadingSettings || currentChange.current?.phase === "saving") {
      return;
    }
    if (nextProvider === provider) {
      updateProviderChange(null);
      return;
    }

    const loading: ProviderChange = {
      phase: "loading",
      provider: nextProvider,
    };
    updateProviderChange(loading);
    setShowToken(false);

    const loaded = await loadProviderToken(runtime, nextProvider).catch(() =>
      Result.fail(undefined)
    );
    if (currentChange.current !== loading) {
      return;
    }
    if (Result.isFailure(loaded)) {
      updateProviderChange(null);
      notify.error({
        description: loaded.error,
        title: t("settings.errors.tokenLoadFailed"),
      });
      return;
    }

    const saving: ProviderChange = { ...loading, phase: "saving" };
    updateProviderChange(saving);
    const nextModel = PROVIDER_CONFIGS[nextProvider].defaultModel;
    const saved = await runtime
      .storageLocalSet({ aiModel: nextModel, aiProvider: nextProvider })
      .catch(() => Result.fail(undefined));
    if (currentChange.current !== saving) {
      return;
    }
    if (Result.isSuccess(saved)) {
      setAiSettings({
        model: nextModel,
        provider: nextProvider,
        token: loaded.value,
      });
    } else {
      notify.error({
        description: saved.error,
        title: t("settings.errors.providerSaveFailed"),
      });
    }
    updateProviderChange(null);
  };

  const setToken = (value: string): void => {
    if (loadingSettings || currentChange.current) {
      return;
    }
    setAiSettings((previous) => ({ ...previous, token: value }));
  };

  const saveToken = async (): Promise<void> => {
    if (
      loadingSettings ||
      currentChange.current ||
      !isApiKeyProvider(provider)
    ) {
      return;
    }
    const tokenKey = getAiProviderTokenKey(provider);
    await saveLocalString(tokenKey, token);
  };

  const clearToken = async (): Promise<void> => {
    if (
      loadingSettings ||
      currentChange.current ||
      !isApiKeyProvider(provider)
    ) {
      return;
    }
    const tokenKey = getAiProviderTokenKey(provider);
    await clearLocalString(tokenKey, () =>
      setAiSettings((previous) =>
        previous.provider === provider && previous.token === token
          ? { ...previous, token: "" }
          : previous
      )
    );
  };

  const testToken = async (): Promise<void> => {
    if (loadingSettings || currentChange.current) {
      return;
    }
    const tokenOverride =
      isApiKeyProvider(provider) && token.trim() ? token.trim() : undefined;
    const responseUnknown = await runtime.sendMessageToBackground<
      TestAiTokenRequest,
      unknown
    >({
      action: "testAiToken",
      provider,
      token: tokenOverride,
    });

    if (Result.isFailure(responseUnknown)) {
      notify.error(responseUnknown.error);
      return;
    }

    if (!isTestAiTokenResponse(responseUnknown.value)) {
      notify.error(t("settings.errors.invalidBackgroundResponse"));
      return;
    }

    const response: TestAiTokenResponse = responseUnknown.value;
    if (Result.isFailure(response)) {
      notify.error(response.error);
      return;
    }

    notify.success(t("settings.success.tokenOk"));
  };

  const savePrompt = async (): Promise<void> => {
    await saveLocalString("aiCustomPrompt", customPrompt);
  };

  const clearPrompt = async (): Promise<void> => {
    await clearLocalString(["aiCustomPrompt", "openaiCustomPrompt"], () =>
      setCustomPrompt("")
    );
  };

  const saveModel = async (value: string): Promise<void> => {
    if (loadingSettings || currentChange.current) {
      return;
    }
    const normalized = normalizeAiModel(provider, value);
    setAiSettings((previous) => ({ ...previous, model: normalized }));
    await runtime.storageLocalSet({
      aiModel: normalized,
    });
  };

  const saveTheme = async (value: Theme): Promise<void> => {
    if (!isTheme(value)) {
      return;
    }
    await runtime.storageLocalSet({ theme: value });
  };

  return {
    aiControlsDisabled: loadingSettings || providerChange !== null,
    changeProvider,
    clearPrompt,
    clearToken,
    customPrompt,
    model: providerChange
      ? PROVIDER_CONFIGS[providerChange.provider].defaultModel
      : model,
    promptInputId,
    provider: providerChange?.provider ?? provider,
    providerSelectionDisabled:
      loadingSettings || providerChange?.phase === "saving",
    saveModel,
    savePrompt,
    saveTheme,
    saveToken,
    setCustomPrompt,
    setShowToken,
    setTheme,
    setToken,
    showToken,
    testToken,
    theme,
    token: providerChange ? "" : token,
    tokenInputId,
  };
}
