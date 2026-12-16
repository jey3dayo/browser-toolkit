import { Result } from "@praha/byethrow";
import type { ChatRequestBody } from "@/ai/adapter";
import { CHATGPT_RESOURCE, CHATGPT_USAGE_URL } from "@/ai/chatgpt/oauth";
import { isAllowedApiOrigin } from "@/constants/api-endpoints";
import { API_FETCH_TIMEOUT_MS } from "@/constants/timeouts";
import { t } from "@/i18n";
import { isRecord } from "@/utils/guards";
import { ignoreRejection } from "@/utils/ignore_rejection";

export type ChatGptResponsesError = {
  status: number | null;
  code: string | null;
  message: string;
};

type ResponsesInput = { role: "user" | "assistant"; content: string };

export function toChatGptResponsesBody(body: ChatRequestBody): {
  model: string;
  instructions?: string;
  input: ResponsesInput[];
  store: false;
  stream: true;
} {
  const systemTexts: string[] = [];
  const input: ResponsesInput[] = [];
  for (const message of body.messages) {
    if (message.role === "system") {
      systemTexts.push(message.content);
    } else if (message.role === "user" || message.role === "assistant") {
      input.push({ content: message.content, role: message.role });
    }
  }

  return {
    model: body.model,
    ...(systemTexts.length > 0
      ? { instructions: systemTexts.join("\n\n") }
      : {}),
    input,
    store: false,
    stream: true,
  };
}

function readString(record: Record<string, unknown>, key: string) {
  const value = record[key];
  return typeof value === "string" && value !== "" ? value : null;
}

function parseErrorBody(status: number, text: string): ChatGptResponsesError {
  const fallback = t("background.api.providerError", {
    provider: "OpenAI",
    status,
  });
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { code: null, message: fallback, status };
  }
  if (!isRecord(json)) {
    return { code: null, message: fallback, status };
  }

  const nested = isRecord(json.error) ? json.error : null;
  const code = nested ? readString(nested, "code") : null;
  const message =
    (nested ? readString(nested, "message") : null) ??
    readString(json, "detail") ??
    (typeof json.error === "string" ? readString(json, "error") : null) ??
    fallback;
  return { code, message, status };
}

type StreamOutcome =
  | { kind: "continue" }
  | { kind: "completed" }
  | { kind: "failed"; error: ChatGptResponsesError };

function failure(
  code: string | null,
  message: string
): { kind: "failed"; error: ChatGptResponsesError } {
  return { error: { code, message, status: null }, kind: "failed" };
}

function parseEventJson(data: string): Record<string, unknown> | null {
  try {
    const json: unknown = JSON.parse(data);
    return isRecord(json) ? json : null;
  } catch {
    return null;
  }
}

function nestedRecord(
  record: Record<string, unknown> | null,
  key: string
): Record<string, unknown> | null {
  const value = record?.[key];
  return isRecord(value) ? value : null;
}

function failureFromRecord(
  error: Record<string, unknown> | null,
  type: string
): StreamOutcome {
  return failure(
    error ? readString(error, "code") : null,
    (error ? readString(error, "message") : null) ?? type
  );
}

function handleStreamEvent(data: string, chunks: string[]): StreamOutcome {
  const json = parseEventJson(data);
  const type = json?.type;
  if (!json || typeof type !== "string") {
    return { kind: "continue" };
  }

  if (type === "response.output_text.delta") {
    if (typeof json.delta === "string") {
      chunks.push(json.delta);
    }
    return { kind: "continue" };
  }
  if (type === "response.completed") {
    return { kind: "completed" };
  }
  if (type === "response.failed" || type === "response.incomplete") {
    return failureFromRecord(
      nestedRecord(nestedRecord(json, "response"), "error"),
      type
    );
  }
  if (type === "error") {
    return failureFromRecord(nestedRecord(json, "error") ?? json, type);
  }
  return { kind: "continue" };
}

const TRAILING_CR = /\r$/;
const LINE_BREAK = /\r\n|\n|\r/;

class SseParser {
  private buffer = "";
  private dataLines: string[] = [];

  push(text: string): string[] {
    this.buffer += text;
    const endsWithCr = this.buffer.endsWith("\r");
    const source = endsWithCr ? this.buffer.slice(0, -1) : this.buffer;
    const lines = source.split(LINE_BREAK);
    const rest = lines.pop() ?? "";
    this.buffer = endsWithCr ? `${rest}\r` : rest;
    return this.consume(lines);
  }

  flush(): string[] {
    const lines =
      this.buffer === "" ? [] : [this.buffer.replace(TRAILING_CR, "")];
    this.buffer = "";
    const events = this.consume(lines);
    if (this.dataLines.length > 0) {
      events.push(this.dataLines.join("\n"));
      this.dataLines = [];
    }
    return events;
  }

  private consume(lines: string[]): string[] {
    const events: string[] = [];
    for (const line of lines) {
      if (line === "") {
        if (this.dataLines.length > 0) {
          events.push(this.dataLines.join("\n"));
          this.dataLines = [];
        }
      } else if (line.startsWith("data:")) {
        const value = line.slice(5);
        this.dataLines.push(value.startsWith(" ") ? value.slice(1) : value);
      }
    }
    return events.filter((data) => data !== "[DONE]");
  }
}

type IdleGuard = {
  signal: AbortSignal;
  arm: () => void;
  clear: () => void;
  isTimedOut: () => boolean;
  attachReader: (reader: ReadableStreamDefaultReader<Uint8Array>) => void;
};

function createIdleGuard(idleTimeoutMs: number): IdleGuard {
  const controller = new AbortController();
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  return {
    arm: () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
        if (reader) {
          ignoreRejection(reader.cancel(), "reader-cancel");
        }
      }, idleTimeoutMs);
    },
    attachReader: (next) => {
      reader = next;
    },
    clear: () => clearTimeout(timer),
    isTimedOut: () => timedOut,
    signal: controller.signal,
  };
}

function plainFailure(
  message: string,
  code: string | null = null
): Result.Result<never, ChatGptResponsesError> {
  return Result.fail({ code, message, status: null });
}

type StreamState = {
  reader: ReadableStreamDefaultReader<Uint8Array>;
  decoder: TextDecoder;
  parser: SseParser;
  chunks: string[];
  guard: IdleGuard;
};

function applyEvents(events: string[], chunks: string[]): StreamOutcome {
  for (const data of events) {
    const outcome = handleStreamEvent(data, chunks);
    if (outcome.kind !== "continue") {
      return outcome;
    }
  }
  return { kind: "continue" };
}

async function readUntilCompleted(
  state: StreamState
): Promise<Result.Result<void, ChatGptResponsesError>> {
  const { done, value } = await state.reader.read();
  if (state.guard.isTimedOut()) {
    return timeoutFailure();
  }
  state.guard.arm();
  const events = done
    ? [...state.parser.push(state.decoder.decode()), ...state.parser.flush()]
    : state.parser.push(state.decoder.decode(value, { stream: true }));
  const outcome = applyEvents(events, state.chunks);
  if (outcome.kind === "failed") {
    return Result.fail(outcome.error);
  }
  if (outcome.kind === "completed") {
    return Result.succeed();
  }
  if (done) {
    return plainFailure(t("background.api.incompleteResponse"));
  }
  return readUntilCompleted(state);
}

function timeoutFailure(): Result.Result<never, ChatGptResponsesError> {
  return plainFailure(t("background.api.connectionTimeout"), "timeout");
}

export function fetchChatGptResponsesText(
  fetchFn: typeof fetch,
  accessToken: string,
  body: ChatRequestBody,
  emptyContentMessage: string,
  options?: { idleTimeoutMs?: number }
): Result.ResultAsync<string, ChatGptResponsesError> {
  const url = `${CHATGPT_RESOURCE}/responses`;
  if (!isAllowedApiOrigin(url)) {
    return Promise.resolve(
      plainFailure(
        t("background.api.disallowedEndpoint", { origin: new URL(url).origin })
      )
    );
  }

  const guard = createIdleGuard(options?.idleTimeoutMs ?? API_FETCH_TIMEOUT_MS);
  guard.arm();
  return requestResponsesText(
    fetchFn,
    url,
    accessToken,
    body,
    emptyContentMessage,
    guard
  )
    .catch((error: unknown) => {
      if (guard.isTimedOut()) {
        return timeoutFailure();
      }
      return plainFailure(
        error instanceof Error && error.message
          ? error.message
          : t("background.api.requestFailed")
      );
    })
    .finally(guard.clear);
}

async function requestResponsesText(
  fetchFn: typeof fetch,
  url: string,
  accessToken: string,
  body: ChatRequestBody,
  emptyContentMessage: string,
  guard: IdleGuard
): Promise<Result.Result<string, ChatGptResponsesError>> {
  const response = await fetchFn(url, {
    body: JSON.stringify(toChatGptResponsesBody(body)),
    headers: {
      Accept: "text/event-stream",
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    method: "POST",
    signal: guard.signal,
  });

  if (!response.ok) {
    return Result.fail(parseErrorBody(response.status, await response.text()));
  }
  if (!response.body) {
    return plainFailure(emptyContentMessage);
  }

  const reader = response.body.getReader();
  guard.attachReader(reader);
  const chunks: string[] = [];
  const finished = await readUntilCompleted({
    chunks,
    decoder: new TextDecoder(),
    guard,
    parser: new SseParser(),
    reader,
  });
  await ignoreRejection(reader.cancel(), "stream-cleanup");
  if (Result.isFailure(finished)) {
    return Result.fail(finished.error);
  }

  const text = chunks.join("").trim();
  return text === "" ? plainFailure(emptyContentMessage) : Result.succeed(text);
}

export function formatChatGptResponsesError(
  error: ChatGptResponsesError
): string {
  switch (error.code) {
    case "subscription_sharing_usage_limit_exceeded":
      return t("background.api.usageLimit", { url: CHATGPT_USAGE_URL });
    case "subscription_sharing_user_not_eligible":
      return t("background.api.ineligible");
    case "subscription_sharing_usage_unavailable":
    case "subscription_sharing_user_unavailable":
      return t("background.api.unavailable");
    case "subscription_sharing_unsupported_capability":
      return t("background.api.unsupportedCapability", {
        message: error.message,
      });
    case "subscription_sharing_invalid_user":
      return t("background.api.reauthRequired");
    case "timeout":
      return t("background.api.retryAfterTimeout");
    default:
      break;
  }
  if (error.status === 401) {
    return t("background.api.reauthRequired");
  }
  if (error.status === 503) {
    return t("background.api.unavailable");
  }
  return error.message;
}
