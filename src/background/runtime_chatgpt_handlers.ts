import { Result } from "@praha/byethrow";
import {
  getChatGptAuthState,
  signOutChatGpt,
  startChatGptSignIn,
} from "@/background/chatgpt_session";
import type {
  ChatGptAuthStateRequest,
  ChatGptSignInRequest,
  ChatGptSignOutRequest,
  RuntimeSendResponse,
} from "@/background/runtime_types";
import { t } from "@/i18n";
import { debugLog } from "@/utils/debug_log";

async function failChatGptRequest(
  action: string,
  error: unknown,
  fallbackMessage: string,
  sendResponse: RuntimeSendResponse
): Promise<void> {
  await debugLog(
    "handleChatGptRequest",
    "ChatGPT request failed",
    { action, error },
    "error"
  );
  sendResponse(
    Result.fail(error instanceof Error ? error.message : fallbackMessage)
  );
}

function handleChatGptAuthStateRequest(
  _request: ChatGptAuthStateRequest,
  sendResponse: RuntimeSendResponse
): boolean {
  getChatGptAuthState()
    .then((state) => {
      sendResponse(Result.succeed(state));
    })
    .catch((error: unknown) =>
      failChatGptRequest(
        "chatgptAuthState",
        error,
        t("chatgptAuth.readStateFailed"),
        sendResponse
      )
    );
  return true;
}

function handleChatGptSignInRequest(
  _request: ChatGptSignInRequest,
  sendResponse: RuntimeSendResponse
): boolean {
  startChatGptSignIn()
    .then((result) => {
      sendResponse(
        Result.isFailure(result)
          ? Result.fail(result.error)
          : Result.succeed({})
      );
    })
    .catch((error: unknown) =>
      failChatGptRequest(
        "chatgptSignIn",
        error,
        t("chatgptAuth.startFailed"),
        sendResponse
      )
    );
  return true;
}

function handleChatGptSignOutRequest(
  _request: ChatGptSignOutRequest,
  sendResponse: RuntimeSendResponse
): boolean {
  signOutChatGpt()
    .then((result) => {
      sendResponse(result);
    })
    .catch((error: unknown) =>
      failChatGptRequest(
        "chatgptSignOut",
        error,
        t("chatgptAuth.signOutFailed"),
        sendResponse
      )
    );
  return true;
}

export const chatGptRuntimeHandlers = {
  chatgptAuthState: handleChatGptAuthStateRequest,
  chatgptSignIn: handleChatGptSignInRequest,
  chatgptSignOut: handleChatGptSignOutRequest,
} as const;
