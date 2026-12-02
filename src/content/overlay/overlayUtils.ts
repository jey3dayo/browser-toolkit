import { t } from "@/i18n";
import type { ExtractedEvent, SummarySource } from "@/shared_types";
import type { OverlayViewModel } from "./OverlayApp";

export function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

export const OVERLAY_TOAST_GAP_PX = 8;
export const OVERLAY_TOAST_ESTIMATED_HEIGHT_PX = 52;
export const OVERLAY_TOAST_SAFE_MARGIN_PX = 16;
export const OVERLAY_PINNED_MARGIN_PX = 16;
export const OVERLAY_TOAST_SURFACE_INSET_BELOW = `calc(100% + ${OVERLAY_TOAST_GAP_PX}px) 0 auto 12px`;
export const OVERLAY_TOAST_SURFACE_INSET_ABOVE = `auto 0 calc(100% + ${OVERLAY_TOAST_GAP_PX}px) 12px`;
export const OVERLAY_TOAST_SURFACE_INSET_INSIDE = "auto 0 12px 12px";

const SELECTION_SECONDARY_REGEX = /^選択範囲:\s*\n([\s\S]*)$/;

export function statusLabelFromStatus(
  status: OverlayViewModel["status"]
): string {
  if (status === "loading") {
    return t("overlay.status.loading");
  }
  if (status === "error") {
    return t("overlay.status.error");
  }
  return "";
}

export function sourceLabelFromSource(source: SummarySource): string {
  return source === "selection"
    ? t("overlay.source.selection")
    : t("overlay.source.page");
}

export function deriveSecondaryText(secondary: string): {
  selectionText: string;
  secondaryText: string;
} {
  const selectionSplit = splitSelectionSecondary(secondary);
  const { selectionText } = selectionSplit;
  const secondaryText = selectionText
    ? selectionSplit.remainder
    : secondary.trim();
  return { secondaryText, selectionText };
}

export function canCopyPrimaryFromViewModel(
  viewModel: OverlayViewModel
): boolean {
  return viewModel.status === "ready" && Boolean(viewModel.primary.trim());
}

export function canOpenCalendarFromViewModel(
  viewModel: OverlayViewModel
): boolean {
  return (
    viewModel.mode === "event" &&
    viewModel.status === "ready" &&
    Boolean(viewModel.calendarUrl?.trim())
  );
}

export function canDownloadIcsFromViewModel(
  viewModel: OverlayViewModel
): boolean {
  return (
    viewModel.mode === "event" &&
    viewModel.status === "ready" &&
    Boolean(viewModel.ics?.trim())
  );
}

export function readyEventFromViewModel(
  viewModel: OverlayViewModel
): ExtractedEvent | null {
  if (!(viewModel.mode === "event" && viewModel.status === "ready")) {
    return null;
  }
  return viewModel.event ?? null;
}

function splitSelectionSecondary(secondary: string): {
  selectionText: string;
  remainder: string;
} {
  const raw = secondary.trim();
  const match = raw.match(SELECTION_SECONDARY_REGEX);
  if (!match) {
    return { remainder: raw, selectionText: "" };
  }

  const afterPrefix = (match[1] ?? "").trim();
  if (!afterPrefix) {
    return { remainder: "", selectionText: "" };
  }

  const tokenHintMarker = `\n\n${t("background.runtime.tokenHint")}`;
  const markerIndex = afterPrefix.indexOf(tokenHintMarker);
  if (markerIndex < 0) {
    return { remainder: "", selectionText: afterPrefix };
  }

  const selectionText = afterPrefix.slice(0, markerIndex).trim();
  const remainder = afterPrefix.slice(markerIndex + 2).trim();
  return { remainder, selectionText };
}
