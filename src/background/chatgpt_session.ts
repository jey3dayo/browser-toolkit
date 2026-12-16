import { Result } from "@praha/byethrow";
import {
  buildChatGptAuthorizeUrl,
  createChatGptPkce,
  isChatGptRedirectUrl,
  randomUrlSafeToken,
} from "@/ai/chatgpt/oauth";
import { CHATGPT_NOT_SIGNED_IN_MESSAGE } from "@/ai/settings";
import {
  type ChatGptAuthState,
  clearSignInState,
  ensureHostId,
  exclusive,
  generation,
  invalidateSession,
  readCredentials,
  readSignInState,
  writeSignInState,
} from "@/background/chatgpt_session_storage";
import {
  type ExchangeOutcome,
  exchangeAuthorizationCode,
  isFresh,
  type PendingSignIn,
  refreshCredentials,
  revokeRefreshToken,
} from "@/background/chatgpt_session_tokens";
import { storageLocalGetTyped, storageLocalRemove } from "@/background/storage";
import { t } from "@/i18n";
import { safeParseChatGptCredentials } from "@/schemas/chatgpt";
import { debugLog } from "@/utils/debug_log";
import { toErrorMessage } from "@/utils/errors";
import { ignoreRejection } from "@/utils/ignore_rejection";
import { showErrorNotification, showNotification } from "@/utils/notifications";

export type { ChatGptAuthState } from "@/background/chatgpt_session_storage";

let startQueue: Promise<unknown> = Promise.resolve();
const completingTabIds = new Set<number>();

export async function getChatGptAuthState(): Promise<ChatGptAuthState> {
  const state = await readSignInState();
  const credentials = await readCredentials();
  if (credentials) {
    return {
      email: credentials.email,
      errorMessage: state?.status === "failed" ? state.message : null,
      status: "signedIn",
    };
  }
  if (state?.status === "pending") {
    return { email: null, errorMessage: null, status: "pending" };
  }
  if (state?.status === "failed") {
    return { email: null, errorMessage: state.message, status: "failed" };
  }
  return { email: null, errorMessage: null, status: "signedOut" };
}

async function tabExists(tabId: number): Promise<boolean> {
  try {
    await chrome.tabs.get(tabId);
    return true;
  } catch {
    return false;
  }
}

async function openSignInTab(): Promise<Result.Result<void, string>> {
  const storage = await storageLocalGetTyped([
    "chatgptCredentials",
    "chatgptClientId",
    "chatgptHostId",
  ]);
  const hostId = await ensureHostId(storage.chatgptHostId);
  const clientId = storage.chatgptClientId ?? null;
  const credentials = safeParseChatGptCredentials(storage.chatgptCredentials);
  const pkce = await createChatGptPkce();
  const state = randomUrlSafeToken(16);
  const nonce = randomUrlSafeToken(16);

  const url = buildChatGptAuthorizeUrl({
    clientId,
    codeChallenge: pkce.challenge,
    hostId,
    idTokenHint: credentials?.idToken ?? null,
    loginHint: credentials?.email ?? null,
    nonce,
    state,
  });
  const tab = await chrome.tabs.create({ url: "about:blank" });
  const tabId = tab.id;
  if (tabId === undefined) {
    return Result.fail(t("chatgptAuth.openTabFailed"));
  }
  await writeSignInState({
    clientId,
    nonce,
    state,
    status: "pending",
    tabId,
    verifier: pkce.verifier,
  });
  try {
    await chrome.tabs.update(tabId, { url });
  } catch (error) {
    await clearSignInState();
    await closeSignInTab(tabId);
    return Result.fail(
      toErrorMessage(error, t("chatgptAuth.navigationFailed"))
    );
  }
  return Result.succeed();
}

async function startOrFocusSignIn(): Promise<Result.Result<void, string>> {
  try {
    const current = await readSignInState();
    if (current?.status === "pending" && (await tabExists(current.tabId))) {
      await chrome.tabs.update(current.tabId, { active: true });
      return Result.succeed();
    }
    return await openSignInTab();
  } catch (error) {
    return Result.fail(toErrorMessage(error, t("chatgptAuth.startFailed")));
  }
}

export function startChatGptSignIn(): Promise<Result.Result<void, string>> {
  const run = startQueue.then(startOrFocusSignIn);
  startQueue = ignoreRejection(run, "session-start");
  return run;
}

async function closeSignInTab(tabId: number): Promise<void> {
  try {
    await chrome.tabs.remove(tabId);
  } catch (error) {
    await debugLog(
      "chatgpt_session",
      "Failed to close sign-in tab",
      { error: toErrorMessage(error, "unknown") },
      "warn"
    );
  }
}

function ifAttemptStillCurrent(
  attemptState: string,
  action: () => Promise<void>
): Promise<void> {
  return exclusive(async () => {
    const current = await readSignInState();
    if (current?.status === "pending" && current.state === attemptState) {
      await action();
    }
  });
}

async function completeSignIn(
  pending: PendingSignIn,
  url: string,
  startGeneration: number
): Promise<void> {
  let outcome: Result.Result<ExchangeOutcome, string>;
  try {
    outcome = await exchangeAuthorizationCode(pending, url, startGeneration);
  } catch (error) {
    outcome = Result.fail(
      toErrorMessage(error, t("settings.chatgpt.errors.failedFallback"))
    );
  }

  if (Result.isSuccess(outcome)) {
    const { value } = outcome;
    if (value.kind === "signedIn") {
      await ifAttemptStillCurrent(pending.state, async () => {
        await clearSignInState();
        await showNotification({
          message: value.email ?? t("notifications.chatgptPlanAvailable"),
          title: t("notifications.chatgptSignedIn"),
        });
      });
    }
  } else if (startGeneration === generation) {
    await ifAttemptStillCurrent(pending.state, async () => {
      await writeSignInState({ message: outcome.error, status: "failed" });
      await showErrorNotification({
        errorMessage: outcome.error,
        title: t("notifications.chatgptSignInFailed"),
      });
    });
  }
  await closeSignInTab(pending.tabId);
}

export async function handleChatGptTabUpdated(
  tabId: number,
  url: string | undefined
): Promise<void> {
  if (!(url && isChatGptRedirectUrl(url)) || completingTabIds.has(tabId)) {
    return;
  }
  completingTabIds.add(tabId);
  const startGeneration = generation;
  try {
    const pending = await readSignInState();
    if (pending?.status !== "pending" || pending.tabId !== tabId) {
      return;
    }
    await completeSignIn(pending, url, startGeneration);
  } finally {
    completingTabIds.delete(tabId);
  }
}

export async function handleChatGptTabRemoved(tabId: number): Promise<void> {
  const pending = await readSignInState();
  if (pending?.status === "pending" && pending.tabId === tabId) {
    await clearSignInState();
  }
}

export function getChatGptAccessToken(options?: {
  forceRefresh?: boolean;
  staleAccessToken?: string;
}): Promise<Result.Result<string, string>> {
  const requestedGeneration = generation;
  return exclusive(async () => {
    try {
      if (requestedGeneration !== generation) {
        return Result.fail(CHATGPT_NOT_SIGNED_IN_MESSAGE);
      }
      const credentials = await readCredentials();
      if (!credentials) {
        return Result.fail(CHATGPT_NOT_SIGNED_IN_MESSAGE);
      }
      const alreadyRenewed =
        options?.staleAccessToken !== undefined &&
        credentials.accessToken !== options.staleAccessToken;
      const reusable = alreadyRenewed || !options?.forceRefresh;
      if (reusable && isFresh(credentials)) {
        return Result.succeed(credentials.accessToken);
      }
      return await refreshCredentials(credentials);
    } catch (error) {
      return Result.fail(toErrorMessage(error, t("chatgptAuth.refreshFailed")));
    }
  });
}

export async function signOutChatGpt(): Promise<
  Result.Result<{ revokeConfirmed: boolean }, string>
> {
  invalidateSession();
  try {
    const credentials = await exclusive(async () => {
      const stored = await readCredentials();
      await storageLocalRemove("chatgptCredentials");
      await clearSignInState();
      return stored;
    });
    if (!credentials) {
      return Result.succeed({ revokeConfirmed: true });
    }
    return Result.succeed({
      revokeConfirmed: await revokeRefreshToken(credentials),
    });
  } catch (error) {
    return Result.fail(toErrorMessage(error, t("chatgptAuth.signOutFailed")));
  }
}
