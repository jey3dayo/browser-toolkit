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

const DOCUMENT_CHECK_TIMEOUT_MS = 3000;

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

async function readSummaryDocument(
  runtime: SummaryTabRuntime,
  tabId: number
): Promise<Result.Result<unknown, string> | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      runtime.sendMessageToTab<GetSummaryDocumentIdMessage, unknown>(tabId, {
        action: "getSummaryDocumentId",
      }),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), DOCUMENT_CHECK_TIMEOUT_MS);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

async function withVerifiedSummaryDocument<T>(
  runtime: SummaryTabRuntime,
  onError: TargetErrorReporter,
  original: WebTab,
  documentId: string,
  proceed: () => Promise<T>
): Promise<T | null> {
  if (!(await readSummaryTab(runtime, onError, original))) {
    return null;
  }
  const response = await readSummaryDocument(runtime, original.id);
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
  if (!(await readSummaryTab(runtime, onError, original))) {
    return null;
  }
  return proceed();
}

export async function runWithSummaryTarget(params: {
  runtime: SummaryTabRuntime;
  onError: TargetErrorReporter;
  confirmPage: (url: string) => Promise<boolean>;
  onRecheck: () => void;
  send: (resolved: { tabId: number; target: SummaryTarget }) => Promise<void>;
}): Promise<void> {
  const active = await readSummaryTab(params.runtime, params.onError);
  if (!active) {
    return;
  }
  const { id, url } = active;
  const response = await params.runtime.sendMessageToTab<
    GetSummaryTargetTextMessage,
    unknown
  >(id, { action: "getSummaryTargetText", includeDocumentId: true });
  if (Result.isFailure(response)) {
    await reportSummaryReadError(
      params.runtime,
      params.onError,
      active,
      "reloadPage"
    );
    return;
  }
  const parsed = safeParse(TrackedTargetSchema, response.value);
  if (!parsed.success) {
    params.onError(t("popup.summaryTarget.reloadPage"));
    return;
  }
  if (!parsed.output.ok) {
    await reportSummaryReadError(
      params.runtime,
      params.onError,
      active,
      "fetchFailed"
    );
    return;
  }
  const { target, documentId } = parsed.output;
  if (target.url !== url) {
    params.onError(t("popup.summaryTarget.targetChanged"));
    return;
  }
  if (!target.text.trim()) {
    await reportSummaryReadError(
      params.runtime,
      params.onError,
      active,
      "emptyText"
    );
    return;
  }
  if (target.source === "page") {
    const confirmed = await withVerifiedSummaryDocument(
      params.runtime,
      params.onError,
      active,
      documentId,
      () => params.confirmPage(url)
    );
    if (!confirmed) {
      return;
    }
  }
  params.onRecheck();
  await withVerifiedSummaryDocument(
    params.runtime,
    params.onError,
    active,
    documentId,
    () => params.send({ tabId: id, target })
  );
}
