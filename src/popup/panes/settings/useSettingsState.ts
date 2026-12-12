import { Result } from "@praha/byethrow";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { getAiProviderTokenKey } from "@/ai/provider-token";
import { DEFAULT_OPENAI_MODEL } from "@/constants/models";
import { t } from "@/i18n";
import { requestAiConnection } from "@/popup/panes/settings/testAiConnection";
import type { PopupPaneBaseProps } from "@/popup/panes/types";
import type { PopupRuntime } from "@/popup/runtime";
import {
  type AiProvider,
  isApiKeyProvider,
  normalizeAiModel,
  PROVIDER_CONFIGS,
  safeParseAiProvider,
} from "@/schemas/provider";
import { AI_TOKEN_PROVIDER_CHANGED } from "@/schemas/test-ai-token-response";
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
  modelReloadRequired: boolean;
  settingsWritePending: boolean;
  connection: ConnectionTest;
  testDisabled: boolean;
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
  model: string | null;
  theme: Theme;
  tokenInputId: string;
  promptInputId: string;
  saveToken: () => Promise<void>;
  clearToken: () => Promise<void>;
  testToken: () => Promise<void>;
  discardConnection: () => void;
  savePrompt: () => Promise<void>;
  clearPrompt: () => Promise<void>;
  saveModel: (value: string) => Promise<void>;
  saveTheme: (value: Theme) => Promise<void>;
};

type ProviderSync = "current" | "mismatch" | "reloadRequired";

export type ConnectionTest =
  | { status: "idle" }
  | { status: "running"; provider: AiProvider }
  | { status: "success"; provider: AiProvider }
  | { status: "failure"; provider: AiProvider; reason: string };

type ModelSave = { status: "idle" | "saving" | "failed" };

type AiOperations = {
  connection: ConnectionTest;
  modelSave: ModelSave;
  providerSync: ProviderSync;
};

const INITIAL_OPERATIONS: AiOperations = {
  connection: { status: "idle" },
  modelSave: { status: "idle" },
  providerSync: "current",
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

function resolveProvider(value: unknown): AiProvider {
  return safeParseAiProvider(value) ?? "openai";
}

function readAiSettings(raw: Partial<LocalStorageData>) {
  const provider = resolveProvider(raw.aiProvider);
  const token = isApiKeyProvider(provider)
    ? raw[getAiProviderTokenKey(provider)]
    : undefined;
  return {
    model: normalizeAiModel(provider, raw.aiModel ?? raw.openaiModel),
    provider,
    token: typeof token === "string" ? token : "",
  };
}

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
  const [{ provider, model, token }, setAiSettings] = useState<
    ReturnType<typeof readAiSettings>
  >({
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
  const [operations, setOperations] = useState(INITIAL_OPERATIONS);
  const currentOperations = useRef(INITIAL_OPERATIONS);
  const committedProvider = useRef<AiProvider | null>(null);
  const persistedModel = useRef<{ value: string }>({
    value: DEFAULT_OPENAI_MODEL,
  });
  const writes = useRef({ prompt: 0, token: 0 });
  const [localWrites, setLocalWrites] = useState(writes.current);
  const [providerChange, setProviderChange] = useState<ProviderChange | null>(
    null
  );
  const currentChange = useRef<ProviderChange | null>(null);
  const tokenInputId = useId();
  const promptInputId = useId();

  const updateOperations = useCallback((patch: Partial<AiOperations>): void => {
    currentOperations.current = { ...currentOperations.current, ...patch };
    setOperations(currentOperations.current);
  }, []);

  const reportProviderMismatch = useCallback((): void => {
    updateOperations({
      connection: { status: "idle" },
      providerSync: "mismatch",
    });
  }, [updateOperations]);

  const discardConnection = useCallback((): void => {
    if (currentOperations.current.connection.status !== "idle") {
      updateOperations({ connection: { status: "idle" } });
    }
  }, [updateOperations]);

  const updateProviderChange = (change: ProviderChange | null): void => {
    currentChange.current = change;
    setProviderChange(change);
  };

  const trackLocalWrite = async <T>(
    target: keyof typeof writes.current,
    write: () => Promise<T>
  ): Promise<T> => {
    writes.current = {
      ...writes.current,
      [target]: writes.current[target] + 1,
    };
    setLocalWrites(writes.current);
    try {
      return await write();
    } finally {
      writes.current = {
        ...writes.current,
        [target]: writes.current[target] - 1,
      };
      setLocalWrites(writes.current);
    }
  };

  const saveLocalString = async (
    key: keyof LocalStorageData,
    value: string,
    target: keyof typeof writes.current
  ): Promise<boolean> => {
    const payload: Record<string, string> = {};
    payload[key] = value;
    const saved = await trackLocalWrite(target, () =>
      runtime.storageLocalSet(payload)
    );
    if (Result.isSuccess(saved)) {
      notify.success(t("settings.success.saved"));
      return true;
    }
    notify.error(t("settings.errors.saveFailed"));
    return false;
  };

  const clearLocalString = async (
    keys: (keyof LocalStorageData)[] | keyof LocalStorageData,
    target: keyof typeof writes.current,
    onCleared: () => void
  ): Promise<void> => {
    const removed = await trackLocalWrite(target, () =>
      runtime.storageLocalRemove(keys)
    );
    if (Result.isSuccess(removed)) {
      onCleared();
      notify.success(t("settings.success.deleted"));
      return;
    }
    notify.error(t("settings.errors.deleteFailed"));
  };

  useEffect(() => {
    let cancelled = false;
    let providerChangedDuringLoad: AiProvider | undefined;
    let legacyModel: string | undefined;

    const applyModelChange = (
      activeProvider: AiProvider,
      newValue: unknown
    ): void => {
      discardConnection();
      if (currentOperations.current.providerSync === "mismatch") {
        return;
      }
      const value = normalizeAiModel(
        activeProvider,
        typeof newValue === "string" ? newValue : legacyModel
      );
      persistedModel.current = { value };
      setAiSettings((previous) =>
        previous.provider === activeProvider
          ? { ...previous, model: value }
          : previous
      );
    };

    const reconcileProviderChange = (
      active: AiProvider,
      next: AiProvider | undefined
    ): boolean => {
      const change = currentChange.current;
      const expected = change?.phase === "saving" ? change.provider : active;
      if (next && next !== expected) {
        reportProviderMismatch();
        return false;
      }
      return expected === active;
    };

    const onChanged =
      typeof chrome === "undefined" ? undefined : chrome.storage?.onChanged;
    const handleStorageChange = (
      changes: Record<string, chrome.storage.StorageChange>,
      areaName: string
    ): void => {
      if (areaName !== "local") {
        return;
      }
      const { current } = committedProvider;
      const next = changes.aiProvider
        ? resolveProvider(changes.aiProvider.newValue)
        : undefined;
      if (current === null) {
        providerChangedDuringLoad = next ?? providerChangedDuringLoad;
        return;
      }
      if (!reconcileProviderChange(current, next)) {
        return;
      }
      if (
        isApiKeyProvider(current) &&
        getAiProviderTokenKey(current) in changes
      ) {
        discardConnection();
      }
      if (changes.aiModel) {
        applyModelChange(current, changes.aiModel.newValue);
      }
    };
    onChanged?.addListener(handleStorageChange);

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
      if (Result.isFailure(loaded)) {
        setLoadResult({ attempt: loadAttempt, runtime, status: "loadFailed" });
        return;
      }
      const raw: Partial<LocalStorageData> = loaded.value;
      const settings = readAiSettings(raw);
      legacyModel = raw.openaiModel;
      persistedModel.current = { value: settings.model };
      committedProvider.current = settings.provider;
      updateOperations({
        ...INITIAL_OPERATIONS,
        providerSync:
          (providerChangedDuringLoad ?? settings.provider) === settings.provider
            ? "current"
            : "mismatch",
      });

      setAiSettings(settings);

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
      onChanged?.removeListener(handleStorageChange);
      currentChange.current = null;
      committedProvider.current = null;
      currentOperations.current = INITIAL_OPERATIONS;
    };
  }, [
    discardConnection,
    loadAttempt,
    reportProviderMismatch,
    runtime,
    updateOperations,
  ]);

  const changeProvider = async (nextProvider: AiProvider): Promise<void> => {
    const { modelSave, providerSync } = currentOperations.current;
    if (
      settingsUnavailable ||
      committedProvider.current !== provider ||
      currentChange.current?.phase === "saving" ||
      modelSave.status === "saving" ||
      providerSync === "mismatch"
    ) {
      return;
    }
    setProviderFailure(null);
    updateOperations({ modelSave: { status: "idle" } });
    if (nextProvider === provider) {
      updateProviderChange(null);
      return;
    }
    if (currentOperations.current.connection.status === "running") {
      notify.info(t("settings.connectionTestDiscarded"));
    }
    discardConnection();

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
    if (currentOperations.current.providerSync === "mismatch") {
      updateProviderChange(null);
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
    updateProviderChange(null);
    if (Result.isFailure(saved)) {
      setProviderFailure(saving);
      return;
    }
    committedProvider.current = nextProvider;
    persistedModel.current = { value: nextModel };
    setAiSettings({
      model: nextModel,
      provider: nextProvider,
      token: loaded.value,
    });
    if (currentOperations.current.providerSync === "reloadRequired") {
      updateOperations({ providerSync: "current" });
    }
  };

  const setToken = (value: string): void => {
    if (
      settingsUnavailable ||
      committedProvider.current !== provider ||
      currentChange.current
    ) {
      return;
    }
    discardConnection();
    setAiSettings((previous) => ({ ...previous, token: value }));
  };

  const saveToken = async (): Promise<void> => {
    if (
      settingsUnavailable ||
      committedProvider.current !== provider ||
      currentChange.current ||
      currentOperations.current.providerSync === "mismatch" ||
      !isApiKeyProvider(provider)
    ) {
      return;
    }
    discardConnection();
    await saveLocalString(getAiProviderTokenKey(provider), token, "token");
  };

  const clearToken = async (): Promise<void> => {
    if (
      settingsUnavailable ||
      committedProvider.current !== provider ||
      currentChange.current ||
      currentOperations.current.providerSync === "mismatch" ||
      !isApiKeyProvider(provider)
    ) {
      return;
    }
    discardConnection();
    await clearLocalString(getAiProviderTokenKey(provider), "token", () =>
      setAiSettings((previous) =>
        previous.provider === provider && previous.token === token
          ? { ...previous, token: "" }
          : previous
      )
    );
  };

  const testToken = async (): Promise<void> => {
    const { connection, modelSave } = currentOperations.current;
    if (
      settingsUnavailable ||
      currentChange.current ||
      committedProvider.current !== provider ||
      modelSave.status === "saving" ||
      connection.status === "running" ||
      writes.current.token > 0
    ) {
      return;
    }
    const request: ConnectionTest = { provider, status: "running" };
    updateOperations({ connection: request });
    const result = await requestAiConnection(
      runtime,
      provider,
      token.trim()
    ).catch(() => Result.fail(t("settings.errors.invalidBackgroundResponse")));
    if (currentOperations.current.connection !== request) {
      return;
    }
    if (Result.isFailure(result)) {
      if (result.error === AI_TOKEN_PROVIDER_CHANGED) {
        reportProviderMismatch();
      } else {
        updateOperations({
          connection: { provider, reason: result.error, status: "failure" },
        });
      }
      return;
    }
    updateOperations({
      connection: { provider, status: "success" },
      providerSync:
        currentOperations.current.providerSync === "mismatch"
          ? "reloadRequired"
          : currentOperations.current.providerSync,
    });
  };

  const savePrompt = async (): Promise<void> => {
    if (settingsUnavailable) {
      return;
    }
    const value = promptDraft ?? customPrompt;
    if (await saveLocalString("aiCustomPrompt", value, "prompt")) {
      setCustomPrompt(value);
      setPromptDraft((current) => (current === promptDraft ? null : current));
    }
  };

  const clearPrompt = async (): Promise<void> => {
    if (settingsUnavailable) {
      return;
    }
    await clearLocalString(
      ["aiCustomPrompt", "openaiCustomPrompt"],
      "prompt",
      () => {
        setCustomPrompt("");
        setPromptDraft((current) => (current === promptDraft ? null : current));
      }
    );
  };

  const saveModel = async (value: string): Promise<void> => {
    if (
      settingsUnavailable ||
      currentChange.current ||
      committedProvider.current !== provider ||
      currentOperations.current.modelSave.status === "saving" ||
      currentOperations.current.providerSync !== "current"
    ) {
      return;
    }
    const operation: ModelSave = { status: "saving" };
    updateOperations({
      connection: INITIAL_OPERATIONS.connection,
      modelSave: operation,
    });
    const loaded = await runtime
      .storageLocalGet(["aiProvider"])
      .catch(() => Result.fail(undefined));
    if (currentOperations.current.modelSave !== operation) {
      return;
    }
    if (currentOperations.current.providerSync !== "current") {
      updateOperations({ modelSave: { status: "idle" } });
      return;
    }
    if (Result.isFailure(loaded)) {
      updateOperations({ modelSave: { status: "failed" } });
      return;
    }
    if (resolveProvider(loaded.value.aiProvider) !== provider) {
      reportProviderMismatch();
      updateOperations({ modelSave: { status: "idle" } });
      return;
    }
    const normalized = normalizeAiModel(provider, value);
    const beforeWrite = persistedModel.current;
    setAiSettings((previous) => ({ ...previous, model: normalized }));
    const saved = await Result.try({
      catch: () => undefined,
      try: () => runtime.storageLocalSet({ aiModel: normalized }),
    });
    if (currentOperations.current.modelSave !== operation) {
      return;
    }
    if (Result.isFailure(saved) || Result.isFailure(saved.value)) {
      const storedModel = persistedModel.current.value;
      setAiSettings((previous) => ({ ...previous, model: storedModel }));
      updateOperations({ modelSave: { status: "failed" } });
    } else {
      if (persistedModel.current === beforeWrite) {
        persistedModel.current = { value: normalized };
      }
      updateOperations({ modelSave: { status: "idle" } });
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
    connection: settingsUnavailable
      ? INITIAL_OPERATIONS.connection
      : operations.connection,
    customPrompt: promptDraft ?? customPrompt,
    discardConnection,
    model:
      settingsUnavailable ||
      providerChange ||
      operations.providerSync !== "current"
        ? null
        : model,
    modelReloadRequired: operations.providerSync !== "current",
    modelSaveFailed: operations.modelSave.status === "failed",
    modelSaving: operations.modelSave.status === "saving",
    promptInputId,
    provider: providerChange?.provider ?? provider,
    providerFailure: settingsUnavailable ? null : providerFailure,
    providerMismatch: operations.providerSync === "mismatch",
    providerSelectionDisabled:
      settingsUnavailable ||
      providerChange?.phase === "saving" ||
      operations.modelSave.status === "saving",
    reloadingSettings: loadStatus === "loading" && loadAttempt > 0,
    reloadSettings: () => {
      if (
        loadStatus !== "loading" &&
        !currentChange.current &&
        currentOperations.current.modelSave.status !== "saving" &&
        writes.current.token + writes.current.prompt === 0
      ) {
        discardConnection();
        committedProvider.current = null;
        setShowToken(false);
        setLoadAttempt((attempt) => attempt + 1);
      }
    },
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
    settingsWritePending: localWrites.token + localWrites.prompt > 0,
    showToken,
    testDisabled:
      operations.modelSave.status === "saving" ||
      operations.connection.status === "running" ||
      localWrites.token > 0,
    testToken,
    theme,
    token: settingsUnavailable || providerChange ? "" : token,
    tokenInputId,
  };
}
