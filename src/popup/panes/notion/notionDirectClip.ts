import { formMappingSummary } from "@/popup/panes/notion/destinationLabel";
import type { LocalClipState } from "@/popup/panes/notion/notionClipState";
import type { NotionFormComparison } from "@/popup/panes/notion/useNotionFormComparisons";
import type { NotionError, NotionForm } from "@/schemas/notion";
import { notionDestinationId } from "@/utils/notion_destination";

export function directClipCandidate(
  forms: readonly NotionForm[],
  lastFormId: string | undefined
): NotionForm | undefined {
  return (
    forms.find(({ id }) => id === lastFormId) ??
    (forms.length === 1 ? forms[0] : undefined)
  );
}

export function formsComparedWith(
  forms: readonly NotionForm[],
  form: NotionForm
): NotionForm[] {
  const destination = notionDestinationId(form);
  const summary = formMappingSummary(form);
  return forms.filter(
    (other) =>
      notionDestinationId(other) === destination ||
      formMappingSummary(other) === summary
  );
}

export type DirectClipStep = "wait" | "choose" | "clip";

export function directClipStep({
  candidate,
  comparison,
  destinations,
  local,
}: {
  candidate: NotionForm | undefined;
  comparison: NotionFormComparison | undefined;
  destinations: {
    error?: NotionError;
    loading: boolean;
    options?: ReadonlyMap<string, unknown>;
  };
  local: LocalClipState;
}): DirectClipStep {
  if (local.status !== "ready") {
    return "wait";
  }
  if (!(local.token && candidate)) {
    return "choose";
  }
  if (destinations.loading || destinations.error || comparison?.loading) {
    return "wait";
  }
  const selectable =
    destinations.options?.has(notionDestinationId(candidate)) &&
    !comparison?.blocked;
  return selectable ? "clip" : "choose";
}

export function pendingDirectCandidate(
  local: LocalClipState,
  deciding: boolean
) {
  return deciding && local.status === "ready" && local.token
    ? directClipCandidate(local.forms, local.lastFormId)
    : undefined;
}
