import { Result } from "@praha/byethrow";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { getAiProviderTokenKey } from "@/ai/provider-token";
import { DEFAULT_OPENAI_MODEL } from "@/constants/models";
import { t } from "@/i18n";
import { requestAiConnection } from "@/popup/panes/settings/testAiConnection";
import type { PopupPaneBaseProps } from "@/popup/panes/types";
import type { PopupRuntime, TestAiTokenResponse } from "@/popup/runtime";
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
import { ignoreRejection } from "@/utils/ignore_rejection";

export type UseSettingsState = ReturnType<typeof useSettingsState>;

export type ConnectionTest =
  | { status: "idle" }
  | { status: "running"; provider: AiProvider }
  | { status: "complete"; provider: AiProvider; result: TestAiTokenResponse };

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

type Load =
  | { request: { reloading: boolean }; observedProvider?: AiProvider }
  | Result.Result<void, string>;
type LocalField = "token" | "prompt";
type Completed = Result.Result<void, string>;

type Settings = {
  load: Load;
  provider: AiProvider;
  providerSync: "current" | "mismatch" | "reloadRequired";
  providerChange: ProviderChange | Result.Result<void, ProviderChange>;
  model: { value: string | undefined };
  modelWrite: { saving: true } | Completed;
  legacyModel?: string;
  token: string;
  showToken: boolean;
  prompt: { value: string; dirty: boolean };
  theme: Theme;
  connection: ConnectionTest;
  writes: Partial<Record<LocalField, symbol>>;
};

const IDLE_CONNECTION: ConnectionTest = { status: "idle" };
const INITIAL_SETTINGS: Settings = {
  connection: IDLE_CONNECTION,
  load: { request: { reloading: false } },
  model: { value: DEFAULT_OPENAI_MODEL },
  modelWrite: Result.succeed(),
  prompt: { dirty: false, value: "" },
  provider: "openai",
  providerChange: Result.succeed(),
  providerSync: "current",
  showToken: false,
  theme: "auto",
  token: "",
  writes: {},
};

const SETTINGS_KEYS: (keyof LocalStorageData)[] = [
  "aiProvider",
  "aiModel",
  "aiCustomPrompt",
  "openaiApiToken",
  "anthropicApiToken",
  "zaiApiToken",
  "openaiCustomPrompt",
  "openaiModel",
  "theme",
];

function resolveProvider(value: unknown): AiProvider {
  return safeParseAiProvider(value) ?? "openai";
}

function readToken(
  raw: Partial<LocalStorageData>,
  provider: AiProvider
): string {
  const value = isApiKeyProvider(provider)
    ? raw[getAiProviderTokenKey(provider)]
    : undefined;
  return typeof value === "string" ? value : "";
}

async function attempt<T>(
  run: () => Result.ResultAsync<T, string>,
  error: string
): Result.ResultAsync<T, string> {
  const result = await Result.try({ catch: () => error, try: run });
  return Result.isSuccess(result) ? result.value : result;
}

function loadProviderToken(
  runtime: PopupRuntime,
  provider: AiProvider
): Result.ResultAsync<string, string> {
  if (!isApiKeyProvider(provider)) {
    return Promise.resolve(Result.succeed(""));
  }
  return Result.pipe(
    attempt(
      () => runtime.storageLocalGet([getAiProviderTokenKey(provider)]),
      t("settings.errors.loadFailed")
    ),
    Result.map((raw) => readToken(raw, provider))
  );
}

function isReady(load: Load): boolean {
  return !("request" in load) && Result.isSuccess(load);
}

const MISMATCH: Partial<Settings> = {
  connection: IDLE_CONNECTION,
  providerSync: "mismatch",
};

function settingsFromStorageChange(
  settings: Settings,
  {
    aiProvider,
    aiModel,
    ...changes
  }: Record<string, chrome.storage.StorageChange>
): Partial<Settings> | undefined {
  const { load, provider, providerChange, providerSync } = settings;
  const observedProvider = aiProvider
    ? resolveProvider(aiProvider.newValue)
    : undefined;
  const modelChange = aiModel && {
    connection: IDLE_CONNECTION,
    model: {
      value:
        typeof aiModel.newValue === "string" ? aiModel.newValue : undefined,
    },
  };
  if ("request" in load) {
    return observedProvider
      ? { ...modelChange, load: { ...load, observedProvider } }
      : modelChange;
  }
  if (Result.isFailure(load)) {
    return;
  }
  if ("phase" in providerChange && providerChange.phase === "saving") {
    return observedProvider && observedProvider !== providerChange.provider
      ? MISMATCH
      : modelChange;
  }
  if (observedProvider && observedProvider !== provider) {
    return MISMATCH;
  }
  if (modelChange) {
    return providerSync === "mismatch"
      ? { connection: IDLE_CONNECTION }
      : modelChange;
  }
  if (
    isApiKeyProvider(provider) &&
    settings.token.trim() === "" &&
    getAiProviderTokenKey(provider) in changes
  ) {
    return { connection: IDLE_CONNECTION };
  }
}

function getSettingsStatus({ load, providerChange }: Settings): SettingsStatus {
  if ("request" in load) {
    return "loading";
  }
  if (Result.isFailure(load)) {
    return "loadFailed";
  }
  if ("phase" in providerChange) {
    return providerChange.phase === "loading"
      ? "readingToken"
      : "savingProvider";
  }
  return "ready";
}

function textStorageKey(
  field: LocalField,
  settings: Settings
): keyof LocalStorageData | undefined {
  if (field === "prompt") {
    return "aiCustomPrompt";
  }
  const { provider, providerChange, providerSync } = settings;
  if (
    !("phase" in providerChange) &&
    providerSync !== "mismatch" &&
    isApiKeyProvider(provider)
  ) {
    return getAiProviderTokenKey(provider);
  }
}

function savedTextPatch(
  field: LocalField,
  clear: boolean,
  before: Settings,
  latest: Settings
): Partial<Settings> {
  if (field === "prompt") {
    return latest.prompt === before.prompt
      ? { prompt: { dirty: false, value: clear ? "" : before.prompt.value } }
      : {};
  }
  return clear &&
    before.provider === latest.provider &&
    before.token === latest.token
    ? { token: "" }
    : {};
}

export function useSettingsState({ runtime, notify }: PopupPaneBaseProps) {
  const [state, render] = useState(INITIAL_SETTINGS);
  const current = useRef(INITIAL_SETTINGS);
  const tokenInputId = useId();
  const promptInputId = useId();

  const update = useCallback((patch: Partial<Settings>): void => {
    current.current = { ...current.current, ...patch };
    render(current.current);
  }, []);

  const discardConnection = useCallback((): void => {
    if (current.current.connection.status !== "idle") {
      update({ connection: IDLE_CONNECTION });
    }
  }, [update]);

  const loadSettings = useCallback(
    async (reloading: boolean): Promise<void> => {
      const request = { reloading };
      const beforeRead = current.current.model;
      update({
        connection: IDLE_CONNECTION,
        load: { request },
        modelWrite: Result.succeed(),
        providerChange: Result.succeed(),
        showToken: false,
      });
      const loaded = await attempt(
        () => runtime.storageLocalGet(SETTINGS_KEYS),
        t("settings.errors.loadFailed")
      );
      const { load, model, prompt } = current.current;
      if (!("request" in load) || load.request !== request) {
        return;
      }
      if (Result.isFailure(loaded)) {
        update({ load: loaded });
        return;
      }
      const raw = loaded.value;
      const provider = resolveProvider(raw.aiProvider);
      const theme = isTheme(raw.theme) ? raw.theme : "auto";
      applyTheme(theme, document);
      update({
        legacyModel: raw.openaiModel,
        load: Result.succeed(),
        model: model === beforeRead ? { value: raw.aiModel } : model,
        prompt: prompt.dirty
          ? prompt
          : {
              dirty: false,
              value: raw.aiCustomPrompt ?? raw.openaiCustomPrompt ?? "",
            },
        provider,
        providerSync:
          (load.observedProvider ?? provider) === provider
            ? "current"
            : "mismatch",
        theme,
        token: readToken(raw, provider),
      });
    },
    [runtime, update]
  );

  useEffect(() => {
    const onChanged =
      typeof chrome === "undefined" ? undefined : chrome.storage?.onChanged;
    const storageChanged = (
      changes: Record<string, chrome.storage.StorageChange>,
      area: string
    ): void => {
      if (area === "local") {
        const patch = settingsFromStorageChange(current.current, changes);
        if (patch) {
          update(patch);
        }
      }
    };

    onChanged?.addListener(storageChanged);
    ignoreRejection(loadSettings(false), "load AI settings");
    return () => {
      onChanged?.removeListener(storageChanged);
      current.current = INITIAL_SETTINGS;
    };
  }, [loadSettings, update]);

  const readyAuth = (): Settings | null => {
    const settings = current.current;
    return isReady(settings.load) && !("phase" in settings.providerChange)
      ? settings
      : null;
  };

  const changeProvider = async (provider: AiProvider): Promise<void> => {
    const settings = current.current;
    const { providerChange: pending, providerSync } = settings;
    if (
      !isReady(settings.load) ||
      providerSync === "mismatch" ||
      "saving" in settings.modelWrite ||
      ("phase" in pending && pending.phase === "saving")
    ) {
      return;
    }
    if (provider === settings.provider) {
      update({
        modelWrite: Result.succeed(),
        providerChange: Result.succeed(),
      });
      return;
    }
    if (settings.connection.status === "running") {
      notify.info(t("settings.connectionTestDiscarded"));
    }
    const reading: ProviderChange = { phase: "loading", provider };
    update({
      connection: IDLE_CONNECTION,
      modelWrite: Result.succeed(),
      providerChange: reading,
      showToken: false,
    });
    const token = await loadProviderToken(runtime, provider);
    if (current.current.providerChange !== reading) {
      return;
    }
    if (current.current.providerSync === "mismatch") {
      update({ providerChange: Result.succeed() });
      return;
    }
    if (Result.isFailure(token)) {
      update({ providerChange: Result.fail(reading) });
      return;
    }

    const saving: ProviderChange = { phase: "saving", provider };
    const beforeWrite = current.current.model;
    update({ providerChange: saving });
    const model = PROVIDER_CONFIGS[provider].defaultModel;
    const saved = await attempt(
      () => runtime.storageLocalSet({ aiModel: model, aiProvider: provider }),
      t("settings.errors.saveFailed")
    );
    if (current.current.providerChange !== saving) {
      return;
    }
    if (Result.isFailure(saved)) {
      update({ providerChange: Result.fail(saving) });
      return;
    }
    await finishProviderChange(saving, token.value, model, beforeWrite);
  };

  const finishProviderChange = async (
    saving: ProviderChange,
    token: string,
    defaultModel: string,
    beforeWrite: Settings["model"]
  ): Promise<void> => {
    const { provider } = saving;
    const beforeRead = current.current.model;
    const stored =
      beforeRead === beforeWrite
        ? null
        : await attempt(
            () =>
              runtime.storageLocalGet(["aiProvider", "aiModel", "openaiModel"]),
            t("settings.errors.loadFailed")
          );
    const latest = current.current;
    if (latest.providerChange !== saving) {
      return;
    }
    const verified = stored && Result.isSuccess(stored) ? stored.value : null;
    const mismatch =
      latest.providerSync === "mismatch" ||
      (verified !== null && resolveProvider(verified.aiProvider) !== provider);
    const providerSync =
      stored && Result.isFailure(stored) ? "reloadRequired" : "current";
    const value = verified ? verified.aiModel : defaultModel;
    update({
      legacyModel: verified ? verified.openaiModel : latest.legacyModel,
      model: latest.model === beforeRead ? { value } : latest.model,
      provider,
      providerChange: Result.succeed(),
      providerSync: mismatch ? "mismatch" : providerSync,
      token,
    });
  };

  const writeText = async (
    field: LocalField,
    clear: boolean
  ): Promise<void> => {
    const before = current.current;
    const key = textStorageKey(field, before);
    if (!(key && isReady(before.load)) || before.writes[field]) {
      return;
    }
    const request = Symbol(field);
    update({
      connection: field === "token" ? IDLE_CONNECTION : before.connection,
      writes: { ...before.writes, [field]: request },
    });
    const text = field === "token" ? before.token : before.prompt.value;
    const error = t(
      clear ? "settings.errors.deleteFailed" : "settings.errors.saveFailed"
    );
    const removedKeys: (keyof LocalStorageData)[] | keyof LocalStorageData =
      field === "prompt" ? [key, "openaiCustomPrompt"] : key;
    const result = await attempt(
      () =>
        clear
          ? runtime.storageLocalRemove(removedKeys)
          : runtime.storageLocalSet({ [key]: text }),
      error
    );
    const latest = current.current;
    if (latest.writes[field] !== request) {
      return;
    }
    const writes = { ...latest.writes, [field]: undefined };
    if (Result.isFailure(result)) {
      update({ writes });
      notify.error(error);
      return;
    }
    update({ ...savedTextPatch(field, clear, before, latest), writes });
    notify.success(
      t(clear ? "settings.success.deleted" : "settings.success.saved")
    );
  };

  const testToken = async (): Promise<void> => {
    const settings = readyAuth();
    if (
      !settings ||
      "saving" in settings.modelWrite ||
      settings.writes.token ||
      settings.connection.status === "running"
    ) {
      return;
    }
    const { provider, token } = settings;
    const request: ConnectionTest = { provider, status: "running" };
    update({ connection: request });
    const result = await attempt(
      () => requestAiConnection(runtime, provider, token.trim()),
      t("settings.errors.invalidBackgroundResponse")
    );
    if (current.current.connection !== request) {
      return;
    }
    if (
      Result.isFailure(result) &&
      result.error === AI_TOKEN_PROVIDER_CHANGED
    ) {
      update({
        ...MISMATCH,
        connection: { provider, result, status: "complete" },
      });
      return;
    }
    const { providerSync } = current.current;
    update({
      connection: { provider, result, status: "complete" },
      providerSync:
        Result.isSuccess(result) && providerSync === "mismatch"
          ? "reloadRequired"
          : providerSync,
    });
  };

  const saveModel = async (value: string): Promise<void> => {
    const settings = readyAuth();
    if (
      settings?.providerSync !== "current" ||
      "saving" in settings.modelWrite
    ) {
      return;
    }
    const modelWrite: Settings["modelWrite"] = { saving: true };
    update({ connection: IDLE_CONNECTION, modelWrite });
    const error = t("settings.errors.modelSaveFailed");
    const loaded = await attempt(
      () => runtime.storageLocalGet(["aiProvider"]),
      error
    );
    if (current.current.modelWrite !== modelWrite) {
      return;
    }
    if (current.current.providerSync !== "current") {
      update({ modelWrite: Result.succeed() });
      return;
    }
    if (Result.isFailure(loaded)) {
      update({ modelWrite: loaded });
      return;
    }
    const { provider } = settings;
    if (resolveProvider(loaded.value.aiProvider) !== provider) {
      update({ ...MISMATCH, modelWrite: Result.succeed() });
      return;
    }
    const beforeWrite = current.current.model;
    const model = { value: normalizeAiModel(provider, value) };
    const saved = await attempt(
      () => runtime.storageLocalSet({ aiModel: model.value }),
      error
    );
    if (current.current.modelWrite === modelWrite) {
      update({
        model:
          Result.isSuccess(saved) && current.current.model === beforeWrite
            ? model
            : current.current.model,
        modelWrite: saved,
      });
    }
  };

  const saveTheme = async (value: Theme): Promise<void> => {
    if (isReady(current.current.load) && isTheme(value)) {
      update({ theme: value });
      applyTheme(value, document);
      await runtime.storageLocalSet({ theme: value });
    }
  };

  const reloadSettings = (): void => {
    const settings = current.current;
    if (
      !(
        "request" in settings.load ||
        "phase" in settings.providerChange ||
        "saving" in settings.modelWrite ||
        settings.writes.token ||
        settings.writes.prompt
      )
    ) {
      ignoreRejection(loadSettings(true), "reload AI settings");
    }
  };

  const { load, providerChange, providerSync, modelWrite, writes, connection } =
    state;
  const switching = "phase" in providerChange;
  const modelSaving = "saving" in modelWrite;
  const settingsUnavailable = !isReady(load);
  const aiControlsDisabled = settingsUnavailable || switching;
  const modelReloadRequired = providerSync !== "current";
  return {
    aiControlsDisabled,
    authProvider: state.provider,
    changeProvider,
    clearPrompt: () => writeText("prompt", true),
    clearToken: () => writeText("token", true),
    connection: settingsUnavailable ? IDLE_CONNECTION : connection,
    customPrompt: state.prompt.value,
    discardConnection,
    model:
      aiControlsDisabled || modelReloadRequired
        ? null
        : normalizeAiModel(
            state.provider,
            state.model.value ?? state.legacyModel
          ),
    modelReloadRequired,
    modelSaveFailed: !modelSaving && Result.isFailure(modelWrite),
    modelSaving,
    promptInputId,
    promptWritePending: Boolean(writes.prompt),
    provider: switching ? providerChange.provider : state.provider,
    providerFailure:
      !switching && Result.isFailure(providerChange)
        ? providerChange.error
        : null,
    providerMismatch: providerSync === "mismatch",
    providerSelectionDisabled:
      settingsUnavailable ||
      (switching && providerChange.phase === "saving") ||
      modelSaving,
    reloadingSettings: "request" in load && load.request.reloading,
    reloadSettings,
    saveModel,
    savePrompt: () => writeText("prompt", false),
    saveTheme,
    saveToken: () => writeText("token", false),
    setCustomPrompt: (value: string) => {
      if (isReady(current.current.load)) {
        update({ prompt: { dirty: true, value } });
      }
    },
    setShowToken: (showToken: boolean) => update({ showToken }),
    setToken: (token: string) => {
      if (readyAuth()) {
        update({ connection: IDLE_CONNECTION, token });
      }
    },
    settingsStatus: getSettingsStatus(state),
    settingsUnavailable,
    settingsWritePending: Boolean(writes.token || writes.prompt),
    showToken: state.showToken,
    testDisabled:
      modelSaving || connection.status === "running" || Boolean(writes.token),
    testToken,
    theme: state.theme,
    token: aiControlsDisabled ? "" : state.token,
    tokenInputId,
    tokenWritePending: Boolean(writes.token),
  };
}
