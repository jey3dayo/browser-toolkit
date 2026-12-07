import { Result } from "@praha/byethrow";
import {
  CHATGPT_REDIRECT_URI,
  CHATGPT_RESOURCE,
  CHATGPT_REVOKE_URL,
  CHATGPT_TOKEN_URL,
  type ChatGptTokenSet,
  hasChatGptPlanScope,
  parseChatGptCallback,
  parseChatGptTokenResponse,
  validateChatGptIdToken,
} from "@/ai/chatgpt/oauth";
import {
  keepIssuedClientId,
  persistSignedInCredentials,
} from "@/background/chatgpt_session_storage";
import { storageLocalRemove, storageLocalSet } from "@/background/storage";
import {
  describeDisallowedApiEndpoint,
  isAllowedApiOrigin,
} from "@/constants/api-endpoints";
import type { ChatGptCredentials, ChatGptSignInState } from "@/schemas/chatgpt";
import { toErrorMessage } from "@/utils/errors";
import { fetchWithTimeout } from "@/utils/fetch-with-timeout";

const ACCESS_TOKEN_SKEW_MS = 60_000;
const REVOKE_BACKOFF_MS = [300, 900];

const SESSION_EXPIRED_MESSAGE =
  "ChatGPT のセッションが切れました。設定画面から再度サインインしてください";
const ACCOUNT_MISMATCH_MESSAGE =
  "前回と別の ChatGPT アカウントが選ばれました。もう一度サインインすると、このアカウント用に新しく登録します";
const CODE_EXPIRED_MESSAGE =
  "サインインの有効期限が切れました。もう一度サインインしてください";
const PLAN_REQUIRED_MESSAGE =
  "このアカウントでは ChatGPT プランを利用できません（Plus / Pro が必要です）";

type FormResponse = { status: number; json: unknown };

export type PendingSignIn = Extract<ChatGptSignInState, { status: "pending" }>;

export type ExchangeOutcome =
  | { kind: "signedIn"; email: string | null }
  | { kind: "cancelled" };

async function postForm(
  url: string,
  params: Record<string, string>
): Promise<Result.Result<FormResponse, string>> {
  if (!isAllowedApiOrigin(url)) {
    return Result.fail(describeDisallowedApiEndpoint(url));
  }
  try {
    const response = await fetchWithTimeout(fetch, url, {
      body: new URLSearchParams(params).toString(),
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      method: "POST",
    });
    let json: unknown = null;
    try {
      json = await response.json();
    } catch {
      json = null;
    }
    return Result.succeed({ json, status: response.status });
  } catch (error) {
    return Result.fail(toErrorMessage(error, "ChatGPT への接続に失敗しました"));
  }
}

async function rejectAndRevoke(
  grant: { clientId: string; refreshToken: string },
  message: string
): Promise<Result.Result<never, string>> {
  await revokeRefreshToken(grant);
  return Result.fail(message);
}

async function requestChatGptTokens(
  pending: PendingSignIn,
  clientId: string,
  code: string,
  startGeneration: number
): Promise<Result.Result<ChatGptTokenSet, string>> {
  const response = await postForm(CHATGPT_TOKEN_URL, {
    client_id: clientId,
    code,
    code_verifier: pending.verifier,
    grant_type: "authorization_code",
    redirect_uri: CHATGPT_REDIRECT_URI,
    resource: CHATGPT_RESOURCE,
  });
  if (Result.isFailure(response)) {
    return Result.fail(response.error);
  }
  const tokens = parseChatGptTokenResponse(
    response.value.status,
    response.value.json
  );
  if (Result.isFailure(tokens)) {
    if (tokens.error.code === "invalid_grant") {
      if (pending.clientId === null) {
        await keepIssuedClientId(clientId, startGeneration);
      }
      return Result.fail(CODE_EXPIRED_MESSAGE);
    }
    return Result.fail(tokens.error.message);
  }
  return Result.succeed(tokens.value);
}

type VerifiedTokenSet = {
  accessToken: string;
  expiresIn: number;
  idToken: string;
  refreshToken: string;
  scope: string;
};

type TokenVerification = {
  grant: { clientId: string; refreshToken: string };
  identity: { subject: string; email: string | null };
  now: number;
  tokenSet: VerifiedTokenSet;
};

async function verifyChatGptTokenSet(
  tokenSet: ChatGptTokenSet,
  clientId: string,
  nonce: string
): Promise<Result.Result<TokenVerification, string>> {
  const grant = { clientId, refreshToken: tokenSet.refreshToken };
  if (tokenSet.scope === null || !hasChatGptPlanScope(tokenSet.scope)) {
    return await rejectAndRevoke(grant, PLAN_REQUIRED_MESSAGE);
  }
  if (tokenSet.idToken === null) {
    return await rejectAndRevoke(
      grant,
      "ChatGPT のトークン応答に ID トークンが含まれていません"
    );
  }

  const now = Date.now();
  const identity = validateChatGptIdToken(tokenSet.idToken, {
    clientId,
    nonce,
    nowMs: now,
  });
  if (Result.isFailure(identity)) {
    return await rejectAndRevoke(grant, identity.error);
  }
  return Result.succeed({
    grant,
    identity: identity.value,
    now,
    tokenSet: {
      accessToken: tokenSet.accessToken,
      expiresIn: tokenSet.expiresIn,
      idToken: tokenSet.idToken,
      refreshToken: tokenSet.refreshToken,
      scope: tokenSet.scope,
    },
  });
}

export async function exchangeAuthorizationCode(
  pending: PendingSignIn,
  url: string,
  startGeneration: number
): Promise<Result.Result<ExchangeOutcome, string>> {
  const callback = parseChatGptCallback(url, {
    clientId: pending.clientId,
    state: pending.state,
  });
  if (Result.isFailure(callback)) {
    return Result.fail(callback.error);
  }
  const { clientId, code } = callback.value;

  const tokens = await requestChatGptTokens(
    pending,
    clientId,
    code,
    startGeneration
  );
  if (Result.isFailure(tokens)) {
    return Result.fail(tokens.error);
  }

  const verified = await verifyChatGptTokenSet(
    tokens.value,
    clientId,
    pending.nonce
  );
  if (Result.isFailure(verified)) {
    return Result.fail(verified.error);
  }
  const { grant, identity, now, tokenSet } = verified.value;

  const persisted = await persistSignedInCredentials(
    {
      accessToken: tokenSet.accessToken,
      clientId,
      email: identity.email,
      expiresAtMs: now + tokenSet.expiresIn * 1000,
      idToken: tokenSet.idToken,
      refreshToken: tokenSet.refreshToken,
      scope: tokenSet.scope,
      subject: identity.subject,
    },
    startGeneration
  );
  if (persisted.kind === "saved") {
    if (persisted.replaced) {
      await revokeRefreshToken(persisted.replaced);
    }
    return Result.succeed({ email: identity.email, kind: "signedIn" });
  }
  await revokeRefreshToken(grant);
  if (persisted.kind === "cancelled") {
    return Result.succeed({ kind: "cancelled" });
  }
  return Result.fail(ACCOUNT_MISMATCH_MESSAGE);
}

export function isFresh(credentials: ChatGptCredentials): boolean {
  return credentials.expiresAtMs - ACCESS_TOKEN_SKEW_MS > Date.now();
}

export async function refreshCredentials(
  credentials: ChatGptCredentials
): Promise<Result.Result<string, string>> {
  const response = await postForm(CHATGPT_TOKEN_URL, {
    client_id: credentials.clientId,
    grant_type: "refresh_token",
    refresh_token: credentials.refreshToken,
    resource: CHATGPT_RESOURCE,
  });
  if (Result.isFailure(response)) {
    return Result.fail(response.error);
  }
  const tokens = parseChatGptTokenResponse(
    response.value.status,
    response.value.json
  );
  if (Result.isFailure(tokens)) {
    if (tokens.error.requiresReauth) {
      await storageLocalRemove("chatgptCredentials");
      return Result.fail(SESSION_EXPIRED_MESSAGE);
    }
    return Result.fail(tokens.error.message);
  }

  const { value: tokenSet } = tokens;
  const scope = tokenSet.scope ?? credentials.scope;
  if (!hasChatGptPlanScope(scope)) {
    await revokeRefreshToken({
      clientId: credentials.clientId,
      refreshToken: tokenSet.refreshToken,
    });
    await storageLocalRemove("chatgptCredentials");
    return Result.fail(PLAN_REQUIRED_MESSAGE);
  }
  const renewed: ChatGptCredentials = {
    ...credentials,
    accessToken: tokenSet.accessToken,
    expiresAtMs: Date.now() + tokenSet.expiresIn * 1000,
    idToken: tokenSet.idToken ?? credentials.idToken,
    refreshToken: tokenSet.refreshToken,
    scope,
  };
  await storageLocalSet({ chatgptCredentials: renewed });
  return Result.succeed(renewed.accessToken);
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function revokeRefreshToken(
  credentials: { clientId: string; refreshToken: string },
  attempt = 0
): Promise<boolean> {
  const response = await postForm(CHATGPT_REVOKE_URL, {
    client_id: credentials.clientId,
    token: credentials.refreshToken,
    token_type_hint: "refresh_token",
  });
  if (Result.isSuccess(response)) {
    const { status } = response.value;
    if (status >= 200 && status < 300) {
      return true;
    }
    if (status < 500) {
      return false;
    }
  }
  const backoff = REVOKE_BACKOFF_MS[attempt];
  if (backoff === undefined) {
    return false;
  }
  await delay(backoff);
  return revokeRefreshToken(credentials, attempt + 1);
}
