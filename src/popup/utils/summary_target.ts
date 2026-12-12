import { Result } from "@praha/byethrow";
import { safeParse } from "valibot";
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
    onError(t("popup.summaryTarget.activeTabMissing"));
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
    { action: "getSummaryTargetText" },
    unknown
  >(id, { action: "getSummaryTargetText" });
  if (Result.isFailure(response)) {
    params.onError(t("popup.summaryTarget.reloadPage"));
    return null;
  }
  const parsed = safeParse(SummaryTargetSchema, response.value);
  if (!parsed.success) {
    params.onError(t("popup.summaryTarget.fetchFailed"));
    return null;
  }
  const target = parsed.output;
  if (target.url !== url) {
    params.onError(t("popup.summaryTarget.activeTabMissing"));
    return null;
  }
  if (!target.text.trim()) {
    params.onError(t("popup.summaryTarget.emptyText"));
    return null;
  }
  if (target.source === "page") {
    if (!(await readSummaryTab(params.runtime, params.onError, active))) {
      return null;
    }
    if (!(await params.confirmPage(url))) {
      return null;
    }
  }
  if (!(await readSummaryTab(params.runtime, params.onError, active))) {
    return null;
  }
  return { tabId: id, target };
}
