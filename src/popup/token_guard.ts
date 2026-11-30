import { Result } from "@praha/byethrow";
import { getAiProviderToken } from "@/ai/provider-token";
import { t } from "@/i18n";
import type { PaneNavigator } from "@/popup/panes";
import { safeParseChatGptCredentials } from "@/schemas/chatgpt";
import { isApiKeyProvider, safeParseAiProvider } from "@/schemas/provider";
import type { LocalStorageData } from "@/storage/types";

export type NotificationOptions = {
  message: string;
  action?: {
    label: string;
    onClick: () => void;
  };
};

export type TokenGuardDeps = {
  storageLocalGet: (
    keys: (keyof LocalStorageData)[]
  ) => Result.ResultAsync<Partial<LocalStorageData>, string>;
  showNotification: (
    messageOrOptions: string | NotificationOptions,
    type?: "info" | "error"
  ) => void;
  navigate: PaneNavigator;
};

export type EnsureOpenAiTokenConfiguredError =
  | "missing-token"
  | "storage-error";

function notifyLoadFailed(deps: TokenGuardDeps): void {
  deps.showNotification(
    {
      action: {
        label: t("popup.tokenGuard.openSettings"),
        onClick: () => {
          deps.navigate("pane-settings", { focus: "token" });
        },
      },
      message: t("popup.tokenGuard.loadFailed"),
    },
    "error"
  );
}

export async function ensureOpenAiTokenConfigured(
  deps: TokenGuardDeps
): Result.ResultAsync<void, EnsureOpenAiTokenConfiguredError> {
  let loaded: Result.Result<Partial<LocalStorageData>, string>;
  try {
    loaded = await deps.storageLocalGet([
      "aiProvider",
      "openaiApiToken",
      "anthropicApiToken",
      "zaiApiToken",
      "chatgptCredentials",
    ]);
  } catch {
    notifyLoadFailed(deps);
    return Result.fail("storage-error");
  }
  if (Result.isFailure(loaded)) {
    notifyLoadFailed(deps);
    return Result.fail("storage-error");
  }

  const provider = safeParseAiProvider(loaded.value.aiProvider) ?? "openai";
  const configured = isApiKeyProvider(provider)
    ? getAiProviderToken(loaded.value, provider).trim() !== ""
    : safeParseChatGptCredentials(loaded.value.chatgptCredentials) !== null;

  const tokenConfigured = configured
    ? Result.succeed()
    : Result.fail("missing-token" as const);

  if (Result.isFailure(tokenConfigured)) {
    deps.showNotification(
      {
        action: {
          label: t("popup.tokenGuard.openSettings"),
          onClick: () => {
            deps.navigate("pane-settings", { focus: "token" });
          },
        },
        message: t("popup.tokenGuard.missingToken"),
      },
      "error"
    );
  }

  return tokenConfigured;
}

export async function ensureNotionTokenConfigured(
  deps: TokenGuardDeps
): Result.ResultAsync<string, EnsureOpenAiTokenConfiguredError> {
  const result = await Result.try({
    catch: () => "storage-error" as const,
    try: () => deps.storageLocalGet(["notionApiToken"]),
  });
  const token =
    Result.isSuccess(result) && Result.isSuccess(result.value)
      ? result.value.value.notionApiToken
      : null;
  if (typeof token === "string" && token.trim()) {
    return Result.succeed(token.trim());
  }
  if (token !== undefined && typeof token !== "string") {
    deps.showNotification(t("notionPane.errors.storage"), "error");
    return Result.fail("storage-error");
  }
  deps.showNotification(
    {
      action: {
        label: t("notionPane.openSettings"),
        onClick: () =>
          deps.navigate("pane-notion", {
            focus: "notion-token",
            surface: "options",
          }),
      },
      message: t("notionPane.tokenMissing"),
    },
    "error"
  );
  return Result.fail("missing-token");
}
