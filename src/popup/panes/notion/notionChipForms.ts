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
  return forms.flatMap((form) => {
    const destination = options?.get(notionDestinationId(form));
    if (!destination) {
      return [];
    }
    const name = displayDestinationLabel(destination.label);
    const label = sharing.has(form.id)
      ? `${name} · ${sharedDestinationDetail(form)}`
      : name;
    const full = formDestinationLabel(
      destination,
      form,
      comparisons.get(form.id)?.text
    );
    return [
      {
        form,
        label,
        title: `${label}${full.startsWith(name) ? full.slice(name.length) : ` · ${full}`}`,
      },
    ];
  });
}
