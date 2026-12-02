import { Result } from "@praha/byethrow";
import { safeParse } from "valibot";
import {
  isAllowedApiOrigin,
  NOTION_API_ORIGIN,
} from "@/constants/api-endpoints";
import {
  NotionApiBotSchema,
  NotionApiErrorSchema,
  type NotionConnection,
  type NotionError,
} from "@/schemas/notion";
import type { NotionRatePause } from "@/schemas/notion_session";
import { debugLogSilently } from "@/utils/ignore_rejection";
import { isNotionAccessBlocked } from "@/utils/notion_rate_limit";
import {
  type NotionRequestPriority,
  resetNotionRequestLanes,
  runInNotionLane,
} from "./notion_request_lane";

const NOTION_VERSION = "2026-03-11";
const NOTION_TIMEOUT_MS = 25_000;
const READ_ATTEMPTS = 3;
const BACKOFF_BASE_MS = 1000;
const JITTER_MS = 250;
const UUID_IN_PATH =
  /[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}/giu;
export const NOTION_MAX_BODY_BYTES = 500_000;
const HTTP_SECONDS = /^\d+$/u;
const HTTP_DATE = /^[a-z]{3}, \d{2} [a-z]{3} \d{4} \d{2}:\d{2}:\d{2} GMT$/iu;
const SECRET_IN_MESSAGE =
  /\b(?:bearer\s+[^\s,;]+|(?:secret|ntn)_[\w-]+)|https?:\/\/[^\s"'<>]+/giu;
const QUOTED_VALUE = /"[^"\r\n]*"|'[^'\r\n]*'|`[^`\r\n]*`/gu;
const REDACTED = "[伏字]";

type NotionPath =
  | "/v1/users/me"
  | "/v1/search"
  | "/v1/pages"
  | `/v1/blocks/${string}`
  | `/v1/databases/${string}`
  | `/v1/data_sources/${string}`
  | `/v1/pages/${string}`;
export type NotionResult<T> = Result.Result<T, NotionError>;

export type ApiResponse = {
  json: unknown;
  response: Response;
};

type NotionCall = {
  body?: string;
  method: "GET" | "POST" | "PATCH";
  path: NotionPath;
  priority: NotionRequestPriority;
  token: string;
  url: string;
  waiters: (AbortSignal | undefined)[];
};

function isAbandoned({ waiters }: NotionCall): boolean {
  return waiters.every((signal) => signal?.aborted === true);
}

async function fetchNotion({
  body,
  method,
  token,
  url,
}: NotionCall): Promise<NotionResult<ApiResponse>> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), NOTION_TIMEOUT_MS);
  try {
    const headers = new Headers({
      Authorization: `Bearer ${token}`,
      "Notion-Version": NOTION_VERSION,
    });
    if (body !== undefined) {
      headers.set("Content-Type", "application/json");
    }
    const response = await fetch(url, {
      body,
      cache: "no-store",
      credentials: "omit",
      headers,
      method,
      redirect: "error",
      signal: controller.signal,
    });
    const json: unknown = await response.json().catch(() => null);
    return Result.succeed({ json, response });
  } catch {
    return Result.fail({ kind: "network" });
  } finally {
    clearTimeout(timeout);
  }
}

function getRetryTime(value: string | null): number | undefined {
  if (value === null) {
    return undefined;
  }
  if (HTTP_SECONDS.test(value)) {
    const retryTime = Date.now() + Number(value) * 1000;
    return Number.isNaN(new Date(retryTime).getTime()) ? undefined : retryTime;
  }
  if (HTTP_DATE.test(value)) {
    const retryDate = new Date(value);
    if (
      !Number.isNaN(retryDate.getTime()) &&
      retryDate.toUTCString() === value
    ) {
      return retryDate.getTime();
    }
  }
  return undefined;
}

function parseApiError({ json, response }: ApiResponse) {
  const parsed = safeParse(NotionApiErrorSchema, json);
  return parsed.success && parsed.output.status === response.status
    ? parsed.output
    : undefined;
}

function getRatePause(
  answer: ApiResponse,
  attempt: number
): NotionRatePause | undefined {
  const { status } = answer.response;
  if (!(status === 429 || status === 529)) {
    return undefined;
  }
  const now = Date.now();
  const backoffEnd = now + BACKOFF_BASE_MS * 2 ** (attempt - 1);
  const retryTime = getRetryTime(answer.response.headers.get("Retry-After"));
  const reason =
    status === 429
      ? parseApiError(answer)?.additional_data?.rate_limit_reason
      : undefined;
  return {
    resumeAt: Math.ceil(
      Math.max(retryTime ?? now, backoffEnd) + Math.random() * JITTER_MS
    ),
    status,
    ...(reason && { reason }),
  };
}

function refusedByPause({
  reason,
  resumeAt,
  status,
}: NotionRatePause): NotionError {
  return {
    kind: status === 429 ? "rate-limited" : "overloaded",
    retryAt: new Date(resumeAt).toISOString(),
    status,
    ...(reason && { rateLimitReason: reason }),
  };
}

type LimitedAnswer = { answer: ApiResponse; pause: NotionRatePause };

async function sendNotion(
  call: NotionCall,
  attempts: number,
  attempt = 1,
  limited?: LimitedAnswer
): Promise<NotionResult<ApiResponse>> {
  const outcome = await runInNotionLane(
    call.token,
    async () => {
      const result = await fetchNotion(call);
      const pause = Result.isSuccess(result)
        ? getRatePause(result.value, attempt)
        : undefined;
      if (pause) {
        debugLogSilently(
          "notion",
          "rate limited",
          {
            attempt,
            endpoint: `${call.method} ${call.path.replaceAll(UUID_IN_PATH, ":id")}`,
            reason: pause.reason,
            status: pause.status,
            waitMs: pause.resumeAt - Date.now(),
          },
          "info"
        );
      }
      return {
        pause,
        succeeded: Result.isSuccess(result) && result.value.response.ok,
        value: result,
      };
    },
    () => call.priority,
    () => isAbandoned(call)
  );
  if ("abandoned" in outcome) {
    return Result.fail({ kind: "superseded" });
  }
  if ("refused" in outcome) {
    return limited?.pause === outcome.refused
      ? Result.succeed(limited.answer)
      : Result.fail(refusedByPause(outcome.refused));
  }
  const { pause, value: result } = outcome;
  if (
    Result.isFailure(result) ||
    !pause ||
    attempt >= attempts ||
    isNotionAccessBlocked(pause.reason)
  ) {
    return result;
  }
  return sendNotion(call, attempts, attempt + 1, {
    answer: result.value,
    pause,
  });
}

function isReadCall({ method, path }: NotionCall): boolean {
  return (
    method === "GET" ||
    (method === "POST" &&
      (path === "/v1/search" ||
        (path.startsWith("/v1/data_sources/") && path.endsWith("/query"))))
  );
}

const readsInFlight = new Map<
  string,
  { call: NotionCall; pending: Promise<NotionResult<ApiResponse>> }
>();

export function resetNotionRequestState(): void {
  readsInFlight.clear();
  resetNotionRequestLanes();
}

function sendRequest(
  priority: NotionRequestPriority,
  token: string,
  path: NotionPath,
  body?: string,
  method?: "PATCH",
  signal?: AbortSignal
): Promise<NotionResult<ApiResponse>> {
  const url = `${NOTION_API_ORIGIN}${path}`;
  if (!isAllowedApiOrigin(url)) {
    return Promise.resolve(Result.fail({ kind: "invalid-request" }));
  }
  if (signal?.aborted) {
    return Promise.resolve(Result.fail({ kind: "superseded" }));
  }
  const call: NotionCall = {
    body,
    method: method ?? (body === undefined ? "GET" : "POST"),
    path,
    priority,
    token,
    url,
    waiters: [signal],
  };
  if (!isReadCall(call)) {
    return sendNotion(call, 1);
  }
  const key = JSON.stringify([token, call.method, path, body]);
  const shared = readsInFlight.get(key);
  if (shared) {
    shared.call.waiters.push(signal);
    if (priority === "foreground") {
      shared.call.priority = priority;
    }
    return shared.pending.then((result) =>
      Result.isFailure(result) &&
      result.error.kind === "superseded" &&
      !signal?.aborted
        ? sendRequest(priority, token, path, body, method, signal)
        : result
    );
  }
  const pending = sendNotion(call, READ_ATTEMPTS).finally(() => {
    readsInFlight.delete(key);
  });
  readsInFlight.set(key, { call, pending });
  return pending;
}

export function requestNotion(
  token: string,
  path: NotionPath,
  body?: string,
  method?: "PATCH"
): Promise<NotionResult<ApiResponse>> {
  return sendRequest("foreground", token, path, body, method);
}

export function requestNotionAs(
  priority: NotionRequestPriority,
  token: string,
  path: NotionPath,
  body?: string,
  signal?: AbortSignal
): Promise<NotionResult<ApiResponse>> {
  return sendRequest(priority, token, path, body, undefined, signal);
}

function redactMessage(
  message: string,
  privateValues: readonly string[]
): string {
  let redacted = message;
  for (const value of privateValues) {
    if (value) {
      const escaped = JSON.stringify(value).slice(1, -1);
      redacted = redacted
        .replaceAll(escaped, REDACTED)
        .replaceAll(value, REDACTED);
    }
  }
  return redacted
    .replaceAll(SECRET_IN_MESSAGE, REDACTED)
    .replaceAll(QUOTED_VALUE, REDACTED)
    .replaceAll(/\s+/gu, " ")
    .trim()
    .slice(0, 300);
}

const HTTP_ERROR_KIND: Readonly<Partial<Record<number, NotionError["kind"]>>> =
  {
    401: "unauthorized",
    403: "forbidden",
    404: "not-found",
    409: "conflict",
    429: "rate-limited",
    529: "overloaded",
  };

export function classifyHttpError(
  answer: ApiResponse,
  token: string,
  privateValues: readonly string[] = []
): NotionError {
  const { response } = answer;
  const { status } = response;
  const apiError = parseApiError(answer);
  const code = apiError?.code;
  const message =
    apiError && redactMessage(apiError.message, [token, ...privateValues]);
  const retryTime =
    status === 429 || status === 529
      ? getRetryTime(response.headers.get("Retry-After"))
      : undefined;
  const rateLimitReason =
    status === 429 ? apiError?.additional_data?.rate_limit_reason : undefined;
  const kind =
    HTTP_ERROR_KIND[status] ??
    (code === "validation_error" ? "validation" : "http");
  return {
    kind,
    status,
    ...(code && redactMessage(code, [token]) === code && { code }),
    ...(message && { message }),
    ...(rateLimitReason && { rateLimitReason }),
    ...(retryTime !== undefined && {
      retryAt: new Date(retryTime).toISOString(),
    }),
  };
}

export async function testNotionConnection(
  token: string
): Promise<NotionResult<NotionConnection>> {
  const result = await requestNotion(token, "/v1/users/me");
  if (Result.isFailure(result)) {
    return result;
  }
  if (!result.value.response.ok) {
    return Result.fail(classifyHttpError(result.value, token));
  }
  const parsed = safeParse(NotionApiBotSchema, result.value.json);
  if (!parsed.success) {
    return Result.fail({ kind: "invalid-response" });
  }
  const { id: botId, name } = parsed.output;
  return Result.succeed(name ? { botId, name } : { botId });
}
