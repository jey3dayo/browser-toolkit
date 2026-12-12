import { Result } from "@praha/byethrow";
import {
  literal,
  minLength,
  object,
  pipe,
  safeParse,
  string,
  variant,
} from "valibot";
import type {
  GetSummaryDocumentIdMessage,
  GetSummaryTargetTextMessage,
} from "@/content-script-messages";
import { t } from "@/i18n";
import type {
  ActiveTabInfo,
  PopupRuntime,
  SummaryTarget,
} from "@/popup/runtime";
import { SummaryTargetSchema } from "@/schemas/runtime_requests";

type WebTab = ActiveTabInfo & { url: string };
type SummaryTabRuntime = Pick<
  PopupRuntime,
  "getActiveTab" | "sendMessageToTab"
>;
type TargetErrorReporter = (message: string) => void;
type SummaryRunContext = {
  runtime: SummaryTabRuntime;
  onError: TargetErrorReporter;
  signal: AbortSignal;
};

const DOCUMENT_CHECK_TIMEOUT_MS = 3000;
const TARGET_READ_TIMEOUT_MS = 5000;

const DocumentIdSchema = pipe(string(), minLength(1));
const DocumentIdentitySchema = object({
  documentId: DocumentIdSchema,
  url: string(),
});
const TrackedTargetSchema = variant("ok", [
  object({
    documentId: DocumentIdSchema,
    ok: literal(true),
    target: SummaryTargetSchema,
  }),
  object({ ok: literal(false) }),
]);

async function readSummaryTab(
  runtime: SummaryTabRuntime,
  onError: TargetErrorReporter,
  expected?: WebTab
): Promise<WebTab | null> {
  const active = await runtime.getActiveTab();
  if (Result.isFailure(active)) {
    onError(t("popup.summaryTarget.fetchFailed"));
    return null;
  }
  const tab = active.value;
  if (tab?.pendingUrl && (!expected || tab.id === expected.id)) {
    onError(t("popup.summaryTarget.loading"));
    return null;
  }
  if (
    !tab ||
    (expected && (tab.id !== expected.id || tab.url !== expected.url))
  ) {
    onError(
      t(
        expected
          ? "popup.summaryTarget.targetChanged"
          : "popup.summaryTarget.activeTabMissing"
      )
    );
    return null;
  }
  const { url } = tab;
  if (!(url?.startsWith("https://") || url?.startsWith("http://"))) {
    onError(t("popup.summaryTarget.activeTabMissing"));
    return null;
  }
  return { ...tab, url };
}

async function reportSummaryReadError(
  runtime: SummaryTabRuntime,
  onError: TargetErrorReporter,
  expected: WebTab,
  error: "emptyText" | "fetchFailed" | "reloadPage"
): Promise<void> {
  const current = await readSummaryTab(runtime, onError, expected);
  if (current) {
    onError(
      t(
        current.loading
          ? "popup.summaryTarget.loading"
          : `popup.summaryTarget.${error}`
      )
    );
  }
}

async function requestSummaryTab(
  { runtime, signal }: SummaryRunContext,
  tabId: number,
  message: GetSummaryDocumentIdMessage | GetSummaryTargetTextMessage,
  timeoutMs: number
): Promise<Result.Result<unknown, string> | null> {
  if (signal.aborted) {
    return null;
  }
  let stopWaiting: (() => void) | undefined;
  const interrupted = new Promise<null>((resolve) => {
    stopWaiting = () => resolve(null);
  });
  const timer = setTimeout(() => stopWaiting?.(), timeoutMs);
  const onAbort = () => stopWaiting?.();
  signal.addEventListener("abort", onAbort, { once: true });
  try {
    return await Promise.race([
      runtime.sendMessageToTab<typeof message, unknown>(tabId, message),
      interrupted,
    ]);
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", onAbort);
  }
}

async function withVerifiedSummaryDocument<T>(
  context: SummaryRunContext,
  original: WebTab,
  documentId: string,
  proceed: () => Promise<T>
): Promise<T | null> {
  const { runtime, onError, signal } = context;
  if (!(await readSummaryTab(runtime, onError, original)) || signal.aborted) {
    return null;
  }
  const response = await requestSummaryTab(
    context,
    original.id,
    { action: "getSummaryDocumentId" },
    DOCUMENT_CHECK_TIMEOUT_MS
  );
  if (signal.aborted) {
    return null;
  }
  if (!response) {
    onError(t("popup.summaryTarget.documentCheckTimedOut"));
    return null;
  }
  if (Result.isFailure(response)) {
    await reportSummaryReadError(runtime, onError, original, "reloadPage");
    return null;
  }
  const identity = safeParse(DocumentIdentitySchema, response.value);
  if (!identity.success) {
    onError(t("popup.summaryTarget.reloadPage"));
    return null;
  }
  if (
    identity.output.documentId !== documentId ||
    identity.output.url !== original.url
  ) {
    onError(t("popup.summaryTarget.targetChanged"));
    return null;
  }
  if (!(await readSummaryTab(runtime, onError, original)) || signal.aborted) {
    return null;
  }
  return proceed();
}

export async function runWithSummaryTarget(
  params: SummaryRunContext & {
    confirmPage: (url: string) => Promise<boolean>;
    onRecheck: () => void;
    send: (resolved: { tabId: number; target: SummaryTarget }) => Promise<void>;
  }
): Promise<void> {
  const { runtime, signal } = params;
  const onError = (message: string) => {
    if (!signal.aborted) {
      params.onError(message);
    }
  };
  const context = { onError, runtime, signal };
  const active = await readSummaryTab(runtime, onError);
  if (!active || signal.aborted) {
    return;
  }
  const { id, url } = active;
  const response = await requestSummaryTab(
    context,
    id,
    { action: "getSummaryTargetText", includeDocumentId: true },
    TARGET_READ_TIMEOUT_MS
  );
  if (signal.aborted) {
    return;
  }
  if (!response) {
    onError(t("popup.summaryTarget.targetReadTimedOut"));
    return;
  }
  if (Result.isFailure(response)) {
    await reportSummaryReadError(runtime, onError, active, "reloadPage");
    return;
  }
  const parsed = safeParse(TrackedTargetSchema, response.value);
  if (!parsed.success) {
    onError(t("popup.summaryTarget.reloadPage"));
    return;
  }
  if (!parsed.output.ok) {
    await reportSummaryReadError(runtime, onError, active, "fetchFailed");
    return;
  }
  const { target, documentId } = parsed.output;
  if (target.url !== url) {
    onError(t("popup.summaryTarget.targetChanged"));
    return;
  }
  if (!target.text.trim()) {
    await reportSummaryReadError(runtime, onError, active, "emptyText");
    return;
  }
  if (target.source === "page") {
    const confirmed = await withVerifiedSummaryDocument(
      context,
      active,
      documentId,
      () => params.confirmPage(url)
    );
    if (!confirmed || signal.aborted) {
      return;
    }
  }
  params.onRecheck();
  await withVerifiedSummaryDocument(context, active, documentId, () =>
    params.send({ tabId: id, target })
  );
}
