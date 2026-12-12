import { Result } from "@praha/byethrow";
import { useCallback, useEffect, useRef, useState } from "react";
import { t } from "@/i18n";
import {
  isChatGptAuthStateResponse,
  isChatGptSignInResponse,
  isChatGptSignOutResponse,
} from "@/popup/panes/settings/chatgptResponses";
import { testAiConnection } from "@/popup/panes/settings/testAiConnection";
import type { PopupPaneBaseProps } from "@/popup/panes/types";
import type {
  ChatGptAuthState,
  ChatGptAuthStateRequest,
  ChatGptSignInRequest,
  ChatGptSignOutRequest,
} from "@/popup/runtime";
import { safeParseChatGptCredentials } from "@/schemas/chatgpt";
import { ignoreRejection } from "@/utils/ignore_rejection";

const LOCAL_CREDENTIALS_KEY = "chatgptCredentials";
const SESSION_SIGN_IN_KEY = "chatgptSignIn";

export type UseChatGptAccount = {
  auth: ChatGptAuthState | null;
  checkingAuth: boolean;
  opening: boolean;
  busy: boolean;
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;
  testConnection: () => Promise<void>;
};

export function useChatGptAccount(
  params: PopupPaneBaseProps & {
    settingsUnavailable?: boolean;
    onAuthChange?: () => void;
    testConnection?: () => Promise<void>;
    testDisabled?: boolean;
    testRunning?: boolean;
  }
): UseChatGptAccount {
  const { runtime, notify, onAuthChange } = params;
  const [auth, setAuth] = useState<ChatGptAuthState | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(false);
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
        setCheckingAuth(true);
      }
      const response = await runtime
        .sendMessageToBackground<ChatGptAuthStateRequest, unknown>({
          action: "chatgptAuthState",
        })
        .catch(() =>
          Result.fail(t("settings.errors.invalidBackgroundResponse"))
        );
      if (authRead.current !== read) {
        return;
      }
      authRead.current = null;
      setCheckingAuth(false);
      let failure: string | null = null;
      if (Result.isFailure(response)) {
        failure = response.error;
      } else if (isChatGptAuthStateResponse(response.value)) {
        const state = response.value;
        if (Result.isSuccess(state)) {
          setAuth(state.value);
          return;
        }
        failure = state.error;
      } else {
        failure = t("settings.errors.invalidBackgroundResponse");
      }
      const errorMessage = failure;
      setAuth((previous) =>
        !read.hidesAccount && previous
          ? previous
          : { email: null, errorMessage, status: "failed" }
      );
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

  const signIn = async (): Promise<void> => {
    if (params.settingsUnavailable || authRead.current?.hidesAccount) {
      return;
    }
    onAuthChange?.();
    setOpening(true);
    const response = await runtime.sendMessageToBackground<
      ChatGptSignInRequest,
      unknown
    >({ action: "chatgptSignIn" });

    let failure: string | null = null;
    if (Result.isFailure(response)) {
      failure = response.error;
    } else if (!isChatGptSignInResponse(response.value)) {
      failure = t("settings.errors.invalidBackgroundResponse");
    } else if (Result.isFailure(response.value)) {
      failure = response.value.error;
    }

    if (failure !== null) {
      setOpening(false);
      notify.error(failure);
      return;
    }
    await refresh();
    setOpening(false);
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
    try {
      const response = await runtime.sendMessageToBackground<
        ChatGptSignOutRequest,
        unknown
      >({ action: "chatgptSignOut" });
      if (Result.isFailure(response)) {
        notify.error(response.error);
        return;
      }
      if (!isChatGptSignOutResponse(response.value)) {
        notify.error(t("settings.errors.invalidBackgroundResponse"));
        return;
      }
      if (Result.isFailure(response.value)) {
        notify.error(response.value.error);
        return;
      }
      notify.success(
        response.value.value.revokeConfirmed
          ? t("settings.chatgpt.signOutSuccess")
          : t("settings.chatgpt.signOutRevokeUnconfirmed")
      );
      await refresh();
    } finally {
      setBusy(false);
    }
  };

  const testConnection = async (): Promise<void> => {
    if (
      params.settingsUnavailable ||
      params.testDisabled ||
      authRead.current?.hidesAccount
    ) {
      return;
    }
    if (params.testConnection) {
      await params.testConnection();
      return;
    }
    setBusy(true);
    try {
      await testAiConnection({ notify, runtime }, "chatgpt");
    } finally {
      setBusy(false);
    }
  };

  return { auth, busy, checkingAuth, opening, signIn, signOut, testConnection };
}
