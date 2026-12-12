import { Result } from "@praha/byethrow";
import { useEffect, useId, useRef, useState } from "react";
import { getAiProviderTokenKey } from "@/ai/provider-token";
import { DEFAULT_OPENAI_MODEL } from "@/constants/models";
import { t } from "@/i18n";
import { testAiConnection } from "@/popup/panes/settings/testAiConnection";
import type { PopupPaneBaseProps } from "@/popup/panes/types";
import type { PopupRuntime } from "@/popup/runtime";
import {
  type AiProvider,
  isApiKeyProvider,
  normalizeAiModel,
  PROVIDER_CONFIGS,
  safeParseAiProvider,
} from "@/schemas/provider";
import type { LocalStorageData } from "@/storage/types";
import { applyTheme, isTheme, type Theme } from "@/ui/theme";

export type UseSettingsState = {
  provider: AiProvider;
  authProvider: AiProvider;
  settingsStatus: SettingsStatus;
  providerFailure: ProviderChange | null;
  reloadSettings: () => void;
  settingsUnavailable: boolean;
  reloadingSettings: boolean;
  providerMismatch: boolean;
  reportProviderMismatch: (value: AiProvider) => void;
  modelSaving: boolean;
  modelSaveFailed: boolean;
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

export type SettingsStatus =
  | "loading"
  | "loadFailed"
  | "readingToken"
  | "savingProvider"
  | "ready";

export type ProviderChange = {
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
  const [promptDraft, setPromptDraft] = useState<string | null>(null);
  const [theme, setTheme] = useState<Theme>("auto");
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [loadResult, setLoadResult] = useState<{
    runtime: PopupRuntime;
    attempt: number;
    status: "ready" | "loadFailed";
  } | null>(null);
  const loadStatus =
    loadResult?.runtime === runtime && loadResult.attempt === loadAttempt
      ? loadResult.status
      : "loading";
  const settingsUnavailable = loadStatus !== "ready";
  const [providerFailure, setProviderFailure] = useState<ProviderChange | null>(
    null
  );
  const [modelSaving, setModelSaving] = useState(false);
  const [modelSaveFailed, setModelSaveFailed] = useState(false);
  const [mismatchedProvider, reportProviderMismatch] =
    useState<AiProvider | null>(null);
  const modelWrite = useRef<symbol | null>(null);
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
  ): Promise<boolean> => {
    const payload: Record<string, string> = {};
    payload[key] = value;
    const saved = await runtime.storageLocalSet(payload);
    if (Result.isSuccess(saved)) {
      notify.success(t("settings.success.saved"));
      return true;
    }
    notify.error(t("settings.errors.saveFailed"));
    return false;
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
      if (cancelled) {
        return;
      }
      setProviderChange(null);
      setProviderFailure(null);
      setModelSaving(false);
      setModelSaveFailed(false);
      if (Result.isFailure(loaded)) {
        setLoadResult({ attempt: loadAttempt, runtime, status: "loadFailed" });
        return;
      }
      const raw: Partial<LocalStorageData> = loaded.value;
      reportProviderMismatch(null);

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
      setLoadResult({ attempt: loadAttempt, runtime, status: "ready" });
    };

    loadSettings().catch(() => {
      if (!cancelled) {
        setLoadResult({ attempt: loadAttempt, runtime, status: "loadFailed" });
      }
    });

    return () => {
      cancelled = true;
      currentChange.current = null;
      modelWrite.current = null;
    };
  }, [loadAttempt, runtime]);

  const changeProvider = async (nextProvider: AiProvider): Promise<void> => {
    if (
      settingsUnavailable ||
      currentChange.current?.phase === "saving" ||
      modelWrite.current
    ) {
      return;
    }
    setProviderFailure(null);
    setModelSaveFailed(false);
    reportProviderMismatch(null);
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
      setProviderFailure(loading);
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
      setProviderFailure(saving);
    }
    updateProviderChange(null);
  };

  const setToken = (value: string): void => {
    if (settingsUnavailable || currentChange.current) {
      return;
    }
    setAiSettings((previous) => ({ ...previous, token: value }));
  };

  const saveToken = async (): Promise<void> => {
    if (
      settingsUnavailable ||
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
      settingsUnavailable ||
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
    if (settingsUnavailable || currentChange.current) {
      return;
    }
    await testAiConnection(
      params,
      provider,
      token.trim(),
      reportProviderMismatch
    );
  };

  const savePrompt = async (): Promise<void> => {
    if (settingsUnavailable) {
      return;
    }
    const value = promptDraft ?? customPrompt;
    if (await saveLocalString("aiCustomPrompt", value)) {
      setCustomPrompt(value);
      setPromptDraft((current) => (current === promptDraft ? null : current));
    }
  };

  const clearPrompt = async (): Promise<void> => {
    if (settingsUnavailable) {
      return;
    }
    await clearLocalString(["aiCustomPrompt", "openaiCustomPrompt"], () => {
      setCustomPrompt("");
      setPromptDraft((current) => (current === promptDraft ? null : current));
    });
  };

  const saveModel = async (value: string): Promise<void> => {
    if (settingsUnavailable || currentChange.current || modelWrite.current) {
      return;
    }
    const operation = Symbol("settings model save");
    modelWrite.current = operation;
    setModelSaving(true);
    setModelSaveFailed(false);
    const normalized = normalizeAiModel(provider, value);
    setAiSettings((previous) => ({ ...previous, model: normalized }));
    const saved = await Result.try({
      catch: () => undefined,
      try: () => runtime.storageLocalSet({ aiModel: normalized }),
    });
    if (modelWrite.current !== operation) {
      return;
    }
    modelWrite.current = null;
    setModelSaving(false);
    if (Result.isFailure(saved) || Result.isFailure(saved.value)) {
      setAiSettings((previous) => ({ ...previous, model }));
      setModelSaveFailed(true);
    }
  };

  const saveTheme = async (value: Theme): Promise<void> => {
    if (settingsUnavailable || !isTheme(value)) {
      return;
    }
    setTheme(value);
    applyTheme(value, document);
    await runtime.storageLocalSet({ theme: value });
  };

  let settingsStatus: SettingsStatus = loadStatus;
  if (loadStatus === "ready" && providerChange) {
    settingsStatus =
      providerChange.phase === "loading" ? "readingToken" : "savingProvider";
  }

  return {
    aiControlsDisabled: settingsUnavailable || providerChange !== null,
    authProvider: provider,
    changeProvider,
    clearPrompt,
    clearToken,
    customPrompt: promptDraft ?? customPrompt,
    model: providerChange
      ? PROVIDER_CONFIGS[providerChange.provider].defaultModel
      : model,
    modelSaveFailed,
    modelSaving,
    promptInputId,
    provider: providerChange?.provider ?? provider,
    providerFailure: settingsUnavailable ? null : providerFailure,
    providerMismatch: mismatchedProvider === provider,
    providerSelectionDisabled:
      settingsUnavailable || providerChange?.phase === "saving" || modelSaving,
    reloadingSettings: loadStatus === "loading" && loadAttempt > 0,
    reloadSettings: () => {
      if (
        loadStatus !== "loading" &&
        !currentChange.current &&
        !modelWrite.current
      ) {
        setLoadAttempt((attempt) => attempt + 1);
      }
    },
    reportProviderMismatch,
    saveModel,
    savePrompt,
    saveTheme,
    saveToken,
    setCustomPrompt: (value) => {
      if (!settingsUnavailable) {
        setPromptDraft(value);
      }
    },
    setShowToken,
    setToken,
    settingsStatus,
    settingsUnavailable,
    showToken,
    testToken,
    theme,
    token: settingsUnavailable || providerChange ? "" : token,
    tokenInputId,
  };
}
