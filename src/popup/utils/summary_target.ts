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
  if (tab.pendingUrl) {
    onError(t("popup.summaryTarget.loading"));
    return null;
  }
  const { url } = tab;
  if (!(url?.startsWith("https://") || url?.startsWith("http://"))) {
    onError(t("popup.summaryTarget.activeTabMissing"));
    return null;
  }
  return { ...tab, url };
}

async function reportMissingContentScript(
  runtime: SummaryTabRuntime,
  onError: TargetErrorReporter,
  expected: WebTab
): Promise<void> {
  const current = await readSummaryTab(runtime, onError, expected);
  if (current) {
    onError(
      t(
        current.loading
          ? "popup.summaryTarget.loading"
          : "popup.summaryTarget.reloadPage"
      )
    );
  }
}

async function verifySummaryDocument(
  runtime: SummaryTabRuntime,
  onError: TargetErrorReporter,
  original: WebTab,
  documentId: string
): Promise<boolean> {
  if (!(await readSummaryTab(runtime, onError, original))) {
    return false;
  }
  const response = await runtime.sendMessageToTab<
    GetSummaryDocumentIdMessage,
    unknown
  >(original.id, { action: "getSummaryDocumentId" });
  if (Result.isFailure(response)) {
    await reportMissingContentScript(runtime, onError, original);
    return false;
  }
  const identity = safeParse(DocumentIdentitySchema, response.value);
  if (!identity.success) {
    onError(t("popup.summaryTarget.reloadPage"));
    return false;
  }
  if (
    identity.output.documentId !== documentId ||
    identity.output.url !== original.url
  ) {
    onError(t("popup.summaryTarget.targetChanged"));
    return false;
  }
  return (await readSummaryTab(runtime, onError, original)) !== null;
}

export async function fetchSummaryTargetForActiveTab(params: {
  runtime: SummaryTabRuntime;
  onError: TargetErrorReporter;
  confirmPage: (url: string) => Promise<boolean>;
}): Promise<{ tabId: number; target: SummaryTarget } | null> {
  const active = await readSummaryTab(params.runtime, params.onError);
  if (!active) {
    return null;
  }
  const { id, url } = active;
  const response = await params.runtime.sendMessageToTab<
    GetSummaryTargetTextMessage,
    unknown
  >(id, { action: "getSummaryTargetText", includeDocumentId: true });
  if (Result.isFailure(response)) {
    await reportMissingContentScript(params.runtime, params.onError, active);
    return null;
  }
  const parsed = safeParse(TrackedTargetSchema, response.value);
  if (!parsed.success) {
    params.onError(t("popup.summaryTarget.reloadPage"));
    return null;
  }
  if (!parsed.output.ok) {
    params.onError(t("popup.summaryTarget.fetchFailed"));
    return null;
  }
  const { target, documentId } = parsed.output;
  if (target.url !== url) {
    params.onError(t("popup.summaryTarget.targetChanged"));
    return null;
  }
  if (!target.text.trim()) {
    params.onError(t("popup.summaryTarget.emptyText"));
    return null;
  }
  if (target.source === "page") {
    if (
      !(await verifySummaryDocument(
        params.runtime,
        params.onError,
        active,
        documentId
      ))
    ) {
      return null;
    }
    if (!(await params.confirmPage(url))) {
      return null;
    }
  }
  if (
    !(await verifySummaryDocument(
      params.runtime,
      params.onError,
      active,
      documentId
    ))
  ) {
    return null;
  }
  return { tabId: id, target };
}
