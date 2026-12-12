import { Result } from "@praha/byethrow";
import { safeParse } from "valibot";
import { t } from "@/i18n";
import type {
  ActiveTabInfo,
  PopupRuntime,
  SummaryTarget,
} from "@/popup/runtime";
import { SummaryTargetSchema } from "@/schemas/runtime_requests";

function isReadyTab(
  tab: ActiveTabInfo | null
): tab is ActiveTabInfo & { url: string } {
  return Boolean(tab?.url && !tab.loading && !tab.pendingUrl);
}

export async function fetchSummaryTargetForActiveTab(params: {
  runtime: Pick<PopupRuntime, "getActiveTab" | "sendMessageToTab">;
  onError: (message: string) => void;
  confirmPage: (url: string) => Promise<boolean>;
}): Promise<{ tabId: number; target: SummaryTarget } | null> {
  const active = await params.runtime.getActiveTab();
  if (Result.isFailure(active) || !isReadyTab(active.value)) {
    params.onError(t("popup.summaryTarget.activeTabMissing"));
    return null;
  }
  const { id, url } = active.value;
  const response = await params.runtime.sendMessageToTab<
    { action: "getSummaryTargetText" },
    unknown
  >(id, { action: "getSummaryTargetText" });
  if (Result.isFailure(response)) {
    params.onError(t("popup.summaryTarget.activeTabMissing"));
    return null;
  }
  const parsed = safeParse(SummaryTargetSchema, response.value);
  if (!(parsed.success && parsed.output.text.trim())) {
    params.onError(t("popup.summaryTarget.fetchFailed"));
    return null;
  }
  const target = parsed.output;
  if (target.url !== url) {
    params.onError(t("popup.summaryTarget.activeTabMissing"));
    return null;
  }

  if (target.source === "page" && !(await params.confirmPage(url))) {
    return null;
  }

  const current = await params.runtime.getActiveTab();
  if (
    Result.isFailure(current) ||
    !isReadyTab(current.value) ||
    current.value.id !== id ||
    current.value.url !== url
  ) {
    params.onError(t("popup.summaryTarget.activeTabMissing"));
    return null;
  }
  return { tabId: id, target };
}
