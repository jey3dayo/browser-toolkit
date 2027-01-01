import { Result } from "@praha/byethrow";
import { getAiProviderTokenKey } from "@/ai/provider-token";
import { DEFAULT_OPENAI_MODEL } from "@/constants/models";
import { t } from "@/i18n";
import type { PopupRuntime, TestAiTokenResponse } from "@/popup/runtime";
import {
  type AiProvider,
  isApiKeyProvider,
  safeParseAiProvider,
} from "@/schemas/provider";
import type { LocalStorageData } from "@/storage/types";
import type { Theme } from "@/ui/theme";

export type ConnectionTest =
  | { status: "idle" }
  | { status: "running"; provider: AiProvider }
  | { status: "complete"; provider: AiProvider; result: TestAiTokenResponse };

export type SettingsStatus =
  "loading" | "loadFailed" | "readingToken" | "savingProvider" | "ready";

export type ProviderChange = {
  phase: "loading" | "saving";
  provider: AiProvider;
};

type Load =
  | { request: { reloading: boolean }; observedProvider?: AiProvider }
  | Result.Result<void, string>;
export type LocalField = "token" | "prompt";
type Completed = Result.Result<void, string>;

export type Settings = {
  load: Load;
  provider: AiProvider;
  providerSync: "current" | "mismatch" | "reloadRequired";
  providerChange: ProviderChange | Result.Result<void, ProviderChange>;
  model: { value: string | undefined };
  modelWrite: { saving: true } | Completed;
  legacyModel?: string;
  token: string;
  tokenDirty: boolean;
  showToken: boolean;
  prompt: { value: string; dirty: boolean };
  theme: Theme;
  connection: ConnectionTest;
  writes: Partial<Record<LocalField, symbol>>;
};

export const IDLE_CONNECTION: ConnectionTest = { status: "idle" };
export const INITIAL_SETTINGS: Settings = {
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
  tokenDirty: false,
  writes: {},
};

export const SETTINGS_KEYS: (keyof LocalStorageData)[] = [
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

export function resolveProvider(value: unknown): AiProvider {
  return safeParseAiProvider(value) ?? "openai";
}

export function readToken(
  raw: Partial<LocalStorageData>,
  provider: AiProvider
): string {
  const value = isApiKeyProvider(provider)
    ? raw[getAiProviderTokenKey(provider)]
    : undefined;
  return typeof value === "string" ? value : "";
}

export async function attempt<T>(
  run: () => Result.ResultAsync<T, string>,
  error: string
): Result.ResultAsync<T, string> {
  const result = await Result.try({ catch: () => error, try: run });
  return Result.isSuccess(result) ? result.value : result;
}

export function loadProviderToken(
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

export function isReady(load: Load): boolean {
  return !("request" in load) && Result.isSuccess(load);
}

export const MISMATCH: Partial<Settings> = {
  connection: IDLE_CONNECTION,
  providerSync: "mismatch",
};

export function settingsFromStorageChange(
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

export function getSettingsStatus({
  load,
  providerChange,
}: Settings): SettingsStatus {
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

export function textStorageKey(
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

export function savedTextPatch(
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
  if (before.provider !== latest.provider || before.token !== latest.token) {
    return {};
  }
  return clear ? { token: "", tokenDirty: false } : { tokenDirty: false };
}
