import { formMappingSummary } from "@/popup/panes/notion/destinationLabel";
import type { LocalClipState } from "@/popup/panes/notion/notionClipState";
import type { NotionFormComparison } from "@/popup/panes/notion/useNotionFormComparisons";
import type { NotionError, NotionForm } from "@/schemas/notion";
import { notionDestinationId } from "@/utils/notion_destination";

export type FormPreference = {
  lastFormId: string | undefined;
  siteFormId: string | undefined;
};

export function preferredForms(
  forms: readonly NotionForm[],
  { lastFormId, siteFormId }: FormPreference
): NotionForm[] {
  return [...new Set([siteFormId, lastFormId])].flatMap((id) =>
    id ? forms.filter((form) => form.id === id) : []
  );
}

export function directClipCandidates(
  forms: readonly NotionForm[],
  preference: FormPreference
): NotionForm[] {
  const preferred = preferredForms(forms, preference);
  if (preferred.length > 0) {
    return preferred;
  }
  return forms.length === 1 ? [...forms] : [];
}

export function isSelectableForm(
  form: NotionForm,
  options: ReadonlyMap<string, unknown> | undefined,
  comparisons: ReadonlyMap<string, NotionFormComparison>
): boolean {
  return Boolean(
    options?.has(notionDestinationId(form)) &&
      !comparisons.get(form.id)?.blocked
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

export function directClipForm(
  candidates: readonly NotionForm[],
  options: ReadonlyMap<string, unknown> | undefined,
  comparisons: ReadonlyMap<string, NotionFormComparison>
): NotionForm | undefined {
  return candidates.find((form) =>
    isSelectableForm(form, options, comparisons)
  );
}

export function directClipStep({
  candidatePending,
  candidates,
  comparisons,
  destinations,
  local,
  siteKnown,
}: {
  candidatePending: boolean;
  candidates: readonly NotionForm[];
  comparisons: ReadonlyMap<string, NotionFormComparison>;
  destinations: {
    error?: NotionError;
    loading: boolean;
    options?: ReadonlyMap<string, unknown>;
  };
  local: LocalClipState;
  siteKnown: boolean;
}): DirectClipStep {
  if (local.status !== "ready" || !siteKnown) {
    return "wait";
  }
  if (!(local.token && candidates.length > 0)) {
    return "choose";
  }
  if (
    destinations.loading ||
    destinations.error ||
    candidates.some(({ id }) => comparisons.get(id)?.loading)
  ) {
    return "wait";
  }
  const [first] = candidates;
  if (isSelectableForm(first, destinations.options, comparisons)) {
    return "clip";
  }
  if (candidatePending) {
    return "wait";
  }
  return directClipForm(candidates, destinations.options, comparisons)
    ? "clip"
    : "choose";
}
