import { Result } from "@praha/byethrow";
import { literal, minLength, object, pipe, safeParse, string } from "valibot";
import type {
  GetSummaryDocumentIdMessage,
  GetSummaryTargetTextMessage,
} from "@/content-script-messages";
import type {
  ActiveTabInfo,
  PopupRuntime,
  SummaryTarget,
} from "@/popup/runtime";
import { isResultType } from "@/schemas/result";
import { SummaryTargetSchema } from "@/schemas/runtime_requests";

type WebTab = ActiveTabInfo & { url: string };
type SummaryContext = {
  runtime: Pick<PopupRuntime, "getActiveTab" | "sendMessageToTab">;
  signal: AbortSignal;
};
type TargetError =
  | "activeTabMissing"
  | "cancelled"
  | "documentCheckTimedOut"
  | "emptyText"
  | "fetchFailed"
  | "loading"
  | "reloadPage"
  | "tabLookupFailed"
  | "targetChanged"
  | "targetReadTimedOut";

const DocumentIdSchema = pipe(string(), minLength(1));
const DocumentIdentityResponseSchema = object({
  type: literal("Success"),
  value: object({ documentId: DocumentIdSchema, url: string() }),
});
const TrackedTargetSchema = object({
  documentId: DocumentIdSchema,
  target: SummaryTargetSchema,
});
const TrackedTargetErrorSchema = literal("fetchFailed");

const SUMMARY_TIMEOUTS = {
  getSummaryDocumentId: { error: "documentCheckTimedOut", ms: 3000 },
  getSummaryTargetText: { error: "targetReadTimedOut", ms: 5000 },
} satisfies Record<string, { error: TargetError; ms: number }>;

async function readSummaryTab(
  { runtime, signal }: SummaryContext,
  expected?: WebTab
): Result.ResultAsync<WebTab, TargetError> {
  const active = await runtime
    .getActiveTab()
    .catch(() => Result.fail("tabLookupFailed"));
  if (signal.aborted) {
    return Result.fail("cancelled");
  }
  if (Result.isFailure(active)) {
    return Result.fail("tabLookupFailed");
  }
  const tab = active.value;
  if (tab?.pendingUrl && (!expected || tab.id === expected.id)) {
    return Result.fail("loading");
  }
  if (expected && (tab?.id !== expected.id || tab.url !== expected.url)) {
    return Result.fail("targetChanged");
  }
  const url = tab?.url;
  if (!(tab && (url?.startsWith("https://") || url?.startsWith("http://")))) {
    return Result.fail("activeTabMissing");
  }
  return Result.succeed({ ...tab, url });
}

async function readFailure(
  context: SummaryContext,
  tab: WebTab,
  error: "emptyText" | "fetchFailed" | "reloadPage"
): Result.ResultAsync<never, TargetError> {
  const current = await readSummaryTab(context, tab);
  return Result.isFailure(current)
    ? current
    : Result.fail(current.value.loading ? "loading" : error);
}

async function requestSummaryTab(
  context: SummaryContext,
  tab: WebTab,
  message: GetSummaryDocumentIdMessage | GetSummaryTargetTextMessage
): Result.ResultAsync<unknown, TargetError> {
  const { runtime, signal } = context;
  if (signal.aborted) {
    return Result.fail("cancelled");
  }

  const timeout = SUMMARY_TIMEOUTS[message.action];
  const response = await new Promise<Result.Result<unknown, TargetError>>(
    (resolve) => {
      const finish = (result: Result.Result<unknown, TargetError>) => {
        clearTimeout(timer);
        signal.removeEventListener("abort", onAbort);
        resolve(result);
      };
      const onAbort = () => finish(Result.fail("cancelled"));
      const timer = setTimeout(
        () => finish(Result.fail(timeout.error)),
        timeout.ms
      );
      signal.addEventListener("abort", onAbort, { once: true });
      runtime.sendMessageToTab<typeof message, unknown>(tab.id, message).then(
        (reply) =>
          finish(Result.isFailure(reply) ? Result.fail("reloadPage") : reply),
        () => finish(Result.fail("reloadPage"))
      );
    }
  );

  return Result.isFailure(response) && response.error === "reloadPage"
    ? readFailure(context, tab, "reloadPage")
    : response;
}

async function withVerifiedSummaryDocument(
  context: SummaryContext,
  tab: WebTab,
  documentId: string,
  proceed: () => Result.ResultAsync<void, TargetError>
): Result.ResultAsync<void, TargetError> {
  const current = await readSummaryTab(context, tab);
  if (Result.isFailure(current)) {
    return current;
  }
  const response = await requestSummaryTab(context, tab, {
    action: "getSummaryDocumentId",
  });
  if (Result.isFailure(response)) {
    return response;
  }
  const identity = safeParse(DocumentIdentityResponseSchema, response.value);
  if (!identity.success) {
    return Result.fail("reloadPage");
  }
  if (
    identity.output.value.documentId !== documentId ||
    identity.output.value.url !== tab.url
  ) {
    return Result.fail("targetChanged");
  }

  const last = await readSummaryTab(context, tab);
  if (Result.isFailure(last)) {
    return last;
  }
  return context.signal.aborted ? Result.fail("cancelled") : proceed();
}

export async function runWithSummaryTarget(
  params: SummaryContext & {
    confirmPage: (url: string) => Result.ResultAsync<void, "cancelled">;
    send: (resolved: { tabId: number; target: SummaryTarget }) => Promise<void>;
  }
): Result.ResultAsync<void, TargetError> {
  const active = await readSummaryTab(params);
  if (Result.isFailure(active)) {
    return active;
  }
  const tab = active.value;
  const response = await requestSummaryTab(params, tab, {
    action: "getSummaryTargetText",
    includeDocumentId: true,
  });
  if (Result.isFailure(response)) {
    return response;
  }
  const reply = response.value;
  if (!isResultType(reply, TrackedTargetSchema, TrackedTargetErrorSchema)) {
    return Result.fail("reloadPage");
  }
  if (Result.isFailure(reply)) {
    return readFailure(params, tab, reply.error);
  }

  const { target, documentId } = reply.value;
  if (target.url !== tab.url) {
    return Result.fail("targetChanged");
  }
  if (!target.text.trim()) {
    return readFailure(params, tab, "emptyText");
  }
  if (target.source === "page") {
    const confirmation = await withVerifiedSummaryDocument(
      params,
      tab,
      documentId,
      () => params.confirmPage(tab.url)
    );
    if (Result.isFailure(confirmation)) {
      return confirmation;
    }
  }

  if (params.signal.aborted) {
    return Result.fail("cancelled");
  }
  return withVerifiedSummaryDocument(params, tab, documentId, async () => {
    await params.send({ tabId: tab.id, target });
    return Result.succeed();
  });
}
