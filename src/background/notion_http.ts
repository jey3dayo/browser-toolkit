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

const NOTION_VERSION = "2026-03-11";
const NOTION_TIMEOUT_MS = 25_000;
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

export async function requestNotion(
  token: string,
  path: NotionPath,
  body?: string,
  method?: "PATCH"
): Promise<NotionResult<ApiResponse>> {
  const url = `${NOTION_API_ORIGIN}${path}`;
  if (!isAllowedApiOrigin(url)) {
    return Result.fail({ kind: "invalid-request" });
  }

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
      method: method ?? (body === undefined ? "GET" : "POST"),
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

function getRetryAt(value: string | null): string | undefined {
  if (value === null) {
    return undefined;
  }
  if (HTTP_SECONDS.test(value)) {
    const retryDate = new Date(Date.now() + Number(value) * 1000);
    return Number.isNaN(retryDate.getTime())
      ? undefined
      : retryDate.toISOString();
  }
  if (HTTP_DATE.test(value)) {
    const retryDate = new Date(value);
    if (
      !Number.isNaN(retryDate.getTime()) &&
      retryDate.toUTCString() === value
    ) {
      return retryDate.toISOString();
    }
  }
  return undefined;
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
  { json, response }: ApiResponse,
  token: string,
  privateValues: readonly string[] = []
): NotionError {
  const { status } = response;
  const parsed = safeParse(NotionApiErrorSchema, json);
  const apiError =
    parsed.success && parsed.output.status === status
      ? parsed.output
      : undefined;
  const code = apiError?.code;
  const message =
    apiError && redactMessage(apiError.message, [token, ...privateValues]);
  const retryAt =
    status === 429 || status === 529
      ? getRetryAt(response.headers.get("Retry-After"))
      : undefined;
  const kind =
    HTTP_ERROR_KIND[status] ??
    (code === "validation_error" ? "validation" : "http");
  return {
    kind,
    status,
    ...(code && redactMessage(code, [token]) === code && { code }),
    ...(message && { message }),
    ...(retryAt && { retryAt }),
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
