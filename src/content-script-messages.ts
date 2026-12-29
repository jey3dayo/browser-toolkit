import type { Result } from "@praha/byethrow";
import type { AiErrorKind } from "@/ai/error-kind";
import type { ExtractedEvent, SummarySource } from "@/shared_types";

export type SummaryTarget = {
  text: string;
  source: SummarySource;
  title?: string;
  url?: string;
};

type ShowNotificationMessage = {
  action: "showNotification";
  message: string;
};

export type GetSummaryTargetTextMessage = {
  action: "getSummaryTargetText";
  ignoreSelection?: boolean;
  includeDocumentId?: boolean;
};

export type GetSummaryDocumentIdMessage = { action: "getSummaryDocumentId" };

export type TrackedSummaryTargetResponse = Result.Result<
  { documentId: string; target: SummaryTarget },
  "fetchFailed"
>;

type CopyToClipboardMessage = {
  action: "copyToClipboard";
  text: string;
  successMessage?: string;
};

type PasteTemplateMessage = {
  action: "pasteTemplate";
  content: string;
};

export type ActionOverlayRequest = {
  action: "showActionOverlay";
  status: "loading" | "ready" | "error";
  mode: "text" | "event";
  source: SummarySource;
  title: string;
  primary?: string;
  errorKind?: AiErrorKind;
  secondary?: string;
  calendarUrl?: string;
  ics?: string;
  event?: ExtractedEvent;
};

type ShowQrCodeOverlayMessage = {
  action: "showQrCodeOverlay";
  url: string;
};

export type GetSearchBlocklistDiagnosticsMessage = {
  action: "getSearchBlocklistDiagnostics";
};

export type SearchBlocklistDiagnosticsResponse =
  | {
      available: true;
      detectedCount: number;
      blockedCount: number;
      ruleRevision: number;
      engineId: string;
    }
  | { available: false };

export type ContentScriptMessage =
  | ShowNotificationMessage
  | GetSummaryTargetTextMessage
  | GetSummaryDocumentIdMessage
  | CopyToClipboardMessage
  | PasteTemplateMessage
  | ActionOverlayRequest
  | ShowQrCodeOverlayMessage
  | GetSearchBlocklistDiagnosticsMessage;

export type ContentRequest =
  | { action: "enableTableSort" }
  | ContentScriptMessage;
