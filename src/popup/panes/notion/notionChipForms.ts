import {
  displayDestinationLabel,
  formDestinationLabel,
  sharedDestinationDetail,
} from "@/popup/panes/notion/destinationLabel";
import {
  type FormPreference,
  isSelectableForm,
  preferredForms,
} from "@/popup/panes/notion/notionDirectClip";
import type { NotionFormComparison } from "@/popup/panes/notion/useNotionFormComparisons";
import type { NotionDatabaseOption, NotionForm } from "@/schemas/notion";
import { notionDestinationId } from "@/utils/notion_destination";

export type DestinationChip = {
  form: NotionForm;
  label: string;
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
  options,
  selected,
}: {
  chips: readonly NotionForm[];
  comparisons: ReadonlyMap<string, NotionFormComparison>;
  options: ReadonlyMap<string, unknown> | undefined;
  selected: NotionForm | undefined;
}): NotionForm[] {
  if (chips.length === 0) {
    return [];
  }
  const shown = chips.filter(
    (form) =>
      form.id === selected?.id || isSelectableForm(form, options, comparisons)
  );
  return selected && !shown.some(({ id }) => id === selected.id)
    ? [...shown, selected]
    : shown;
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
  return forms.flatMap((form) => {
    const destination = options?.get(notionDestinationId(form));
    if (!destination) {
      return [];
    }
    const label = displayDestinationLabel(destination.label);
    return [
      {
        form,
        label: sharing.has(form.id)
          ? `${label} · ${sharedDestinationDetail(form)}`
          : label,
        title: formDestinationLabel(
          destination,
          form,
          comparisons.get(form.id)?.text
        ),
      },
    ];
  });
}
