import { Result } from "@praha/byethrow";
import { useCallback, useEffect, useRef, useState } from "react";
import { t } from "@/i18n";
import {
  isChatGptAuthStateResponse,
  isChatGptSignInResponse,
  isChatGptSignOutResponse,
} from "@/popup/panes/settings/chatgptResponses";
import type { PopupPaneBaseProps } from "@/popup/panes/types";
import type {
  ChatGptAuthState,
  ChatGptAuthStateRequest,
  ChatGptSignInRequest,
  ChatGptSignOutRequest,
  PopupRuntime,
} from "@/popup/runtime";
import { safeParseChatGptCredentials } from "@/schemas/chatgpt";
import { ignoreRejection } from "@/utils/ignore_rejection";

const LOCAL_CREDENTIALS_KEY = "chatgptCredentials";
const SESSION_SIGN_IN_KEY = "chatgptSignIn";

export type UseChatGptAccount = ReturnType<typeof useChatGptAccount>;

function requestChatGpt<T>(
  runtime: PopupRuntime,
  request:
    | ChatGptAuthStateRequest
    | ChatGptSignInRequest
    | ChatGptSignOutRequest,
  isResponse: (value: unknown) => value is Result.Result<T, string>
): Result.ResultAsync<T, string> {
  const invalidResponse = t("settings.errors.invalidBackgroundResponse");
  return Result.pipe(
    Result.try({
      catch: () => invalidResponse,
      try: () =>
        runtime.sendMessageToBackground<typeof request, unknown>(request),
    }),
    Result.andThen((response) => response),
    Result.andThen((value) =>
      isResponse(value) ? value : Result.fail(invalidResponse)
    )
  );
}

export function useChatGptAccount(
  params: PopupPaneBaseProps & {
    settingsUnavailable?: boolean;
    onAuthChange?: () => void;
    testConnection: () => Promise<void>;
    testDisabled?: boolean;
    testRunning?: boolean;
  }
) {
  const { runtime, notify, onAuthChange } = params;
  const [account, setAccount] = useState<{
    auth: Result.Result<ChatGptAuthState, string> | null;
    checkingAuth: boolean;
  }>({ auth: null, checkingAuth: false });
  const authRead = useRef<{ hidesAccount: boolean } | null>(null);
  const [opening, setOpening] = useState(false);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(
    async (accountChanged = false): Promise<void> => {
      const read = {
        hidesAccount: accountChanged || authRead.current?.hidesAccount === true,
      };
      authRead.current = read;
      if (accountChanged) {
        setAccount((previous) => ({ ...previous, checkingAuth: true }));
      }
      const result = await requestChatGpt(
        runtime,
        { action: "chatgptAuthState" },
        isChatGptAuthStateResponse
      );
      if (authRead.current !== read) {
        return;
      }
      authRead.current = null;
      setAccount((previous) => ({
        auth:
          Result.isFailure(result) && !read.hidesAccount && previous.auth
            ? previous.auth
            : result,
        checkingAuth: false,
      }));
    },
    [runtime]
  );

  useEffect(() => {
    ignoreRejection(
      refresh(),
      "useChatGptAccount: the card falls back to the failed state"
    );

    const onChanged =
      typeof chrome === "undefined" ? undefined : chrome.storage?.onChanged;
    const handleStorageChange = (
      changes: Record<string, chrome.storage.StorageChange>,
      areaName: string
    ): void => {
      const credentials =
        areaName === "local" ? changes[LOCAL_CREDENTIALS_KEY] : undefined;
      let accountChanged = false;
      if (credentials) {
        const before = safeParseChatGptCredentials(
          credentials.oldValue
        )?.subject;
        const after = safeParseChatGptCredentials(
          credentials.newValue
        )?.subject;
        accountChanged = before !== after;
        if (accountChanged) {
          onAuthChange?.();
        }
      } else if (areaName !== "session" || !(SESSION_SIGN_IN_KEY in changes)) {
        return;
      }
      ignoreRejection(
        refresh(accountChanged),
        "useChatGptAccount: refresh account state"
      );
    };
    onChanged?.addListener(handleStorageChange);

    return () => {
      onChanged?.removeListener(handleStorageChange);
      authRead.current = null;
    };
  }, [onAuthChange, refresh]);

  const retryAuth = async (): Promise<void> => {
    if (!(params.settingsUnavailable || authRead.current?.hidesAccount)) {
      await refresh(true);
    }
  };

  const signIn = async (): Promise<void> => {
    if (params.settingsUnavailable || authRead.current?.hidesAccount) {
      return;
    }
    onAuthChange?.();
    setOpening(true);
    await requestChatGpt(
      runtime,
      { action: "chatgptSignIn" },
      isChatGptSignInResponse
    )
      .then(async (result) => {
        if (Result.isFailure(result)) {
          notify.error(result.error);
        } else {
          await refresh();
        }
      })
      .finally(() => setOpening(false));
  };

  const signOut = async (): Promise<void> => {
    if (
      params.settingsUnavailable ||
      params.testRunning ||
      authRead.current?.hidesAccount
    ) {
      return;
    }
    onAuthChange?.();
    setBusy(true);
    await requestChatGpt(
      runtime,
      { action: "chatgptSignOut" },
      isChatGptSignOutResponse
    )
      .then(async (result) => {
        if (Result.isFailure(result)) {
          notify.error(result.error);
        } else {
          notify.success(
            t(
              result.value.revokeConfirmed
                ? "settings.chatgpt.signOutSuccess"
                : "settings.chatgpt.signOutRevokeUnconfirmed"
            )
          );
          await refresh();
        }
      })
      .finally(() => setBusy(false));
  };

  const testConnection = async (): Promise<void> => {
    if (
      params.settingsUnavailable ||
      params.testDisabled ||
      authRead.current?.hidesAccount
    ) {
      return;
    }
    await params.testConnection();
  };

  const { auth, checkingAuth } = account;
  return {
    auth: auth && Result.isSuccess(auth) ? auth.value : null,
    authReadError: auth && Result.isFailure(auth) ? auth.error : null,
    busy,
    checkingAuth,
    opening,
    retryAuth,
    signIn,
    signOut,
    testConnection,
  };
}
