import { useCallback, useMemo } from "react";
import { Icon } from "@/components/icon";
import { Button } from "@/components/shared/Button";
import { Toggle, ToggleGroup } from "@/components/shared/Toggle";
import { t } from "@/i18n";
import { formsSharingDestination } from "@/popup/panes/notion/destinationLabel";
import {
  type DestinationChip,
  destinationChips,
} from "@/popup/panes/notion/notionChipForms";
import type { NotionFormComparison } from "@/popup/panes/notion/useNotionFormComparisons";
import type { NotionDatabaseOption, NotionForm } from "@/schemas/notion";

export function useDestinationChipItems({
  chips,
  comparisons,
  forms,
  options,
}: {
  chips: readonly NotionForm[];
  comparisons: ReadonlyMap<string, NotionFormComparison>;
  forms: readonly NotionForm[] | null;
  options: ReadonlyMap<string, NotionDatabaseOption> | undefined;
}): DestinationChip[] {
  return useMemo(
    () =>
      destinationChips(chips, {
        comparisons,
        options,
        sharing: formsSharingDestination(forms),
      }),
    [chips, comparisons, forms, options]
  );
}

export function NotionDestinationChips({
  children,
  disabled,
  items,
  onOther,
  onSelect,
  selectedId,
}: {
  children?: React.ReactNode;
  disabled: boolean;
  items: readonly DestinationChip[];
  onOther: () => void;
  onSelect: (form: NotionForm) => void;
  selectedId: string | undefined;
}): React.JSX.Element {
  const select = useCallback(
    (pressed: string[]) => {
      const form = items.find(({ form: item }) => item.id === pressed[0])?.form;
      if (form) {
        onSelect(form);
      }
    },
    [items, onSelect]
  );
  return (
    <div className="notion-destination-chips">
      <div className="notion-destination-chip-list">
        <ToggleGroup
          aria-label={t("notionPane.destinationChips")}
          disabled={disabled}
          onValueChange={select}
          value={selectedId ? [selectedId] : []}
          className="notion-destination-chip-group"
        >
          {items.map(({ form, label, name, title }) => (
            <Toggle
              aria-label={name}
              key={form.id}
              title={title}
              value={form.id}
              className="notion-destination-chip"
            >
              <span className="notion-destination-chip-label">{label}</span>
            </Toggle>
          ))}
        </ToggleGroup>
        <Button
          className="notion-destination-chip"
          disabled={disabled}
          onClick={onOther}
          type="button"
        >
          <Icon aria-hidden="true" name="plus" size={14} />
          <span className="notion-destination-chip-label">
            {t("notionPane.otherDestinations")}
          </span>
        </Button>
      </div>
      {children}
    </div>
  );
}
