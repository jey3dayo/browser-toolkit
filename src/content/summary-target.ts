import { getCachedSelection } from "@/content/selection-cache";
import type { SummaryTarget } from "@/content-script-messages";
import { t } from "@/i18n";

function normalizeText(text: string): string {
  return text
    .replace(/\r\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function buildSelectionTarget(text: string): SummaryTarget {
  return {
    source: "selection",
    text,
    title: document.title ?? "",
    url: window.location.href,
  };
}

function buildPageTarget(text: string): SummaryTarget {
  return {
    source: "page",
    text,
    title: document.title ?? "",
    url: window.location.href,
  };
}

function getLiveSelectionTarget(): SummaryTarget | null {
  const selection = window.getSelection()?.toString().trim() ?? "";
  if (!selection) {
    return null;
  }
  return buildSelectionTarget(selection);
}

export function getSummaryTargetText(options?: {
  ignoreSelection?: boolean;
}): SummaryTarget {
  if (!options?.ignoreSelection) {
    const selectionTarget = getLiveSelectionTarget();
    if (selectionTarget) {
      return selectionTarget;
    }
    const cachedSelection = getCachedSelection();
    if (cachedSelection) {
      return buildSelectionTarget(cachedSelection);
    }
  }

  const bodyText = document.body?.innerText ?? "";
  const MAX_RETURN_CHARS = 60_000;
  const normalized = normalizeText(bodyText);
  const clipped =
    normalized.length > MAX_RETURN_CHARS
      ? `${normalized.slice(0, MAX_RETURN_CHARS)}\n\n${t(
          "content.summaryTarget.omitted"
        )}`
      : normalized;
  return buildPageTarget(clipped);
}
