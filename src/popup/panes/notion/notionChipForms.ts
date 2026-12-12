import {
  destinationDetails,
  displayDestinationLabel,
  formDestinationSummaryWithoutClipAction,
  formMappingSummary,
  sharedDestinationDetail,
} from "@/popup/panes/notion/destinationLabel";
import type { NotionFormComparison } from "@/popup/panes/notion/useNotionFormComparisons";
import type {
  NotionDatabaseOption,
  NotionDestinationIcon,
  NotionForm,
} from "@/schemas/notion";
import {
  normalizeNotionDestinationText,
  notionDestinationId,
} from "@/utils/notion_destination";

export type DestinationChip = {
  form: NotionForm;
  icon?: NotionDestinationIcon;
  keep: string;
  label: string;
  main: string;
  name: string;
  title: string | undefined;
};

export type FormPreference = {
  lastFormId: string | undefined;
  siteFormId: string | undefined;
};

function preferredForms(
  forms: readonly NotionForm[],
  { lastFormId, siteFormId }: FormPreference
): NotionForm[] {
  return [...new Set([siteFormId, lastFormId])].flatMap((id) =>
    id ? forms.filter((form) => form.id === id) : []
  );
}

function isSelectableForm(
  form: NotionForm,
  options: ReadonlyMap<string, unknown> | undefined,
  comparisons: ReadonlyMap<string, NotionFormComparison>
): boolean {
  return Boolean(
    options?.has(notionDestinationId(form)) &&
      !comparisons.get(form.id)?.blocked
  );
}

const NOTION_DESTINATION_CHIP_LIMIT = 3;
const NOTION_DESTINATION_CHIP_CANDIDATE_LIMIT = 8;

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
    NOTION_DESTINATION_CHIP_CANDIDATE_LIMIT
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
  const shown = chips
    .filter(
      (form) =>
        form.id === current?.id || isSelectableForm(form, options, comparisons)
    )
    .slice(0, NOTION_DESTINATION_CHIP_LIMIT);
  if (!current || shown.some(({ id }) => id === current.id)) {
    return shown;
  }
  return [...shown.slice(0, NOTION_DESTINATION_CHIP_LIMIT - 1), current];
}

type ChipDraft = {
  action: boolean;
  clashes: boolean;
  comparison: string | undefined;
  destination: NotionDatabaseOption;
  details: string[];
  distinguished: boolean;
  form: NotionForm;
  name: string;
};

const CHIP_PREFIX_LENGTH = 14;
const CHIP_TAIL_LENGTH = 8;
const PART_SEPARATOR = " · ";

function visibleText({ details, name }: ChipDraft): string {
  return [name, ...details].join(PART_SEPARATOR);
}

function collidingDrafts(
  drafts: readonly ChipDraft[],
  key: (draft: ChipDraft) => string
): ChipDraft[] {
  const groups = new Map<string, ChipDraft[]>();
  for (const draft of drafts) {
    const known = groups.get(key(draft)) ?? [];
    known.push(draft);
    groups.set(key(draft), known);
  }
  return [...groups.values()].filter((group) => group.length > 1).flat();
}

function addActionDetail(draft: ChipDraft): void {
  if (!draft.action) {
    draft.action = true;
    draft.details.push(sharedDestinationDetail(draft.form, true));
  }
}

function distinguishByText(drafts: readonly ChipDraft[]): void {
  const sameText = (draft: ChipDraft) =>
    normalizeNotionDestinationText(visibleText(draft));
  for (const draft of collidingDrafts(drafts, sameText)) {
    addActionDetail(draft);
    draft.distinguished = true;
  }
  for (const draft of collidingDrafts(drafts, sameText)) {
    if (draft.comparison) {
      draft.details.push(draft.comparison);
    }
  }
}

function accessibleName(draft: ChipDraft, label: string): string {
  const added = new Set(draft.details);
  const comparison =
    draft.comparison && added.has(draft.comparison)
      ? undefined
      : draft.comparison;
  const destination = draft.clashes ? undefined : draft.destination;
  const rest = draft.action
    ? formDestinationSummaryWithoutClipAction(
        destination,
        draft.form,
        comparison,
        true
      )
    : [
        destinationDetails(destination),
        formMappingSummary(draft.form, true),
        comparison,
      ]
        .filter(Boolean)
        .join(PART_SEPARATOR);
  const parts = [label, rest].filter(Boolean).join(PART_SEPARATOR);
  return [...new Set(parts.split(PART_SEPARATOR))].join(PART_SEPARATOR);
}

function chipPrefix(draft: ChipDraft): string {
  return Array.from(normalizeNotionDestinationText(visibleText(draft)))
    .slice(0, CHIP_PREFIX_LENGTH)
    .join("");
}

function toChip(draft: ChipDraft, tail: boolean): DestinationChip {
  const label = visibleText(draft);
  const letters = Array.from(draft.name);
  const split = tail && letters.length > CHIP_TAIL_LENGTH;
  const main = split
    ? letters.slice(0, -CHIP_TAIL_LENGTH).join("")
    : draft.name;
  const keep = label.slice(main.length);
  const name = accessibleName(draft, label);
  return {
    form: draft.form,
    icon: draft.destination.icon,
    keep,
    label,
    main,
    name,
    title:
      draft.distinguished || draft.clashes || draft.action || split
        ? name
        : undefined,
  };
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
  const drafts: ChipDraft[] = named.map(({ destination, form, name }) => {
    const clashes =
      (destinationsByName.get(normalizeNotionDestinationText(name))?.size ??
        0) > 1;
    const action = sharing.has(form.id);
    return {
      action,
      clashes,
      comparison: comparisons.get(form.id)?.text,
      destination,
      details: [
        clashes && destinationDetails(destination),
        action && sharedDestinationDetail(form, true),
      ].filter((detail): detail is string => Boolean(detail)),
      distinguished: false,
      form,
      name,
    };
  });
  distinguishByText(drafts);
  const crowded = new Set(
    collidingDrafts(drafts, chipPrefix).map(({ form }) => form.id)
  );
  return drafts.map((draft) => toChip(draft, crowded.has(draft.form.id)));
}
