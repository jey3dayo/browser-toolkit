import {
  destinationDetails,
  displayDestinationLabel,
  formDestinationSummaryWithoutClipAction,
  formMappingSummary,
  sharedDestinationDetail,
} from "@/popup/panes/notion/destinationLabel";
import {
  type FormPreference,
  isSelectableForm,
  preferredForms,
} from "@/popup/panes/notion/notionDirectClip";
import type { NotionFormComparison } from "@/popup/panes/notion/useNotionFormComparisons";
import type { NotionDatabaseOption, NotionForm } from "@/schemas/notion";
import {
  normalizeNotionDestinationText,
  notionDestinationId,
} from "@/utils/notion_destination";

export type DestinationChip = {
  form: NotionForm;
  label: string;
  name: string;
  title: string;
};

export const NOTION_DESTINATION_CHIP_LIMIT = 3;

export function destinationChipForms(
  forms: readonly NotionForm[],
  preference: FormPreference
): NotionForm[] {
  if (forms.length < 2) {
    return [];
  }
  const preferred = preferredForms(forms, preference);
  const ids = new Set(preferred.map(({ id }) => id));
  return [...preferred, ...forms.filter(({ id }) => !ids.has(id))].slice(
    0,
    NOTION_DESTINATION_CHIP_LIMIT
  );
}

export function visibleChipForms({
  chips,
  comparisons,
  enabled,
  forms,
  options,
  selected,
}: {
  chips: readonly NotionForm[];
  comparisons: ReadonlyMap<string, NotionFormComparison>;
  enabled: boolean;
  forms: readonly NotionForm[];
  options: ReadonlyMap<string, unknown> | undefined;
  selected: NotionForm | undefined;
}): NotionForm[] {
  if (!enabled || chips.length === 0) {
    return [];
  }
  const current = forms.find(({ id }) => id === selected?.id);
  const shown = chips.filter(
    (form) =>
      form.id === current?.id || isSelectableForm(form, options, comparisons)
  );
  if (!current || shown.some(({ id }) => id === current.id)) {
    return shown;
  }
  return [...shown.slice(0, NOTION_DESTINATION_CHIP_LIMIT - 1), current];
}

export function destinationChips(
  forms: readonly NotionForm[],
  {
    comparisons,
    options,
    sharing,
  }: {
    comparisons: ReadonlyMap<string, NotionFormComparison>;
    options: ReadonlyMap<string, NotionDatabaseOption> | undefined;
    sharing: ReadonlySet<string>;
  }
): DestinationChip[] {
  const named = forms.flatMap((form) => {
    const destination = options?.get(notionDestinationId(form));
    return destination
      ? [
          {
            destination,
            form,
            name: displayDestinationLabel(destination.label),
          },
        ]
      : [];
  });
  const destinationsByName = new Map<string, Set<string>>();
  for (const { destination, name } of named) {
    const key = normalizeNotionDestinationText(name);
    const known = destinationsByName.get(key) ?? new Set<string>();
    known.add(notionDestinationId(destination));
    destinationsByName.set(key, known);
  }
  return named.map(({ destination, form, name }) => {
    const clashes =
      (destinationsByName.get(normalizeNotionDestinationText(name))?.size ??
        0) > 1;
    const details = clashes ? destinationDetails(destination) : "";
    const shared = sharing.has(form.id);
    const label = [name, details, shared && sharedDestinationDetail(form)]
      .filter(Boolean)
      .join(" · ");
    const comparison = comparisons.get(form.id)?.text;
    const rest = shared
      ? formDestinationSummaryWithoutClipAction(
          clashes ? undefined : destination,
          form,
          comparison
        )
      : [
          clashes ? "" : destinationDetails(destination),
          formMappingSummary(form),
          comparison,
        ]
          .filter(Boolean)
          .join(" · ");
    const accessibleName = [label, rest].filter(Boolean).join(" · ");
    return {
      form,
      label,
      name: accessibleName,
      title: shared || clashes ? accessibleName : label,
    };
  });
}
