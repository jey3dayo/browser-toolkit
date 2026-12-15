import type { AiResult } from "@/ai/error-kind";
import type { SummaryTarget as SharedSummaryTarget } from "@/content-script-messages";
import type { ExtractedEvent, SummarySource } from "@/shared_types";

export type {
  ContentScriptMessage,
  SummaryTarget,
} from "@/content-script-messages";
export type { SyncStorageData } from "@/storage/types";

export type BackgroundRequest = {
  action: "runContextAction";
  tabId: number;
  actionId: string;
  target?: SharedSummaryTarget;
  source?: "popup" | "contextMenu";
};

export type RunContextActionSuccessPayload =
  | { resultType: "text"; text: string; source: SummarySource }
  | { resultType: "event"; eventText: string; source: SummarySource };

export type RunContextActionResponse = AiResult<RunContextActionSuccessPayload>;

export type SummarizeEventSuccessPayload = {
  event: ExtractedEvent;
  eventText: string;
  calendarUrl?: string;
  calendarError?: string;
};

export type SummarizeEventResponse = AiResult<SummarizeEventSuccessPayload>;

export type ContextMenuTabParams = {
  tabId: number;
  tab?: chrome.tabs.Tab;
};
