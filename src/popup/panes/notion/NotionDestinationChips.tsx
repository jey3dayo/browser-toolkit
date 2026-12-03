import { useCallback, useMemo } from "react";
import { Icon } from "@/components/icon";
import { Button } from "@/components/shared/Button";
import { Toggle, ToggleGroup } from "@/components/shared/Toggle";
import { t } from "@/i18n";
import { formsSharingDestination } from "@/popup/panes/notion/destinationLabel";
import { destinationChips } from "@/popup/panes/notion/notionChipForms";
import {
  awaitsRememberedTarget,
  type ClipView,
} from "@/popup/panes/notion/notionClipState";
import type { NotionFormComparison } from "@/popup/panes/notion/useNotionFormComparisons";
import type { NotionDatabaseOption, NotionForm } from "@/schemas/notion";

export function NotionDestinationChips({
  chips,
  comparisons,
  forms,
  onOther,
  onSelect,
  options,
  selectedId,
  view,
}: {
  chips: readonly NotionForm[];
  comparisons: ReadonlyMap<string, NotionFormComparison>;
  forms: readonly NotionForm[] | null;
  onOther: () => void;
  onSelect: (form: NotionForm) => void;
  options: ReadonlyMap<string, NotionDatabaseOption> | undefined;
  selectedId: string | undefined;
  view: ClipView;
}): React.JSX.Element | null {
  const items = useMemo(
    () =>
      destinationChips(chips, {
        comparisons,
        options,
        sharing: formsSharingDestination(forms),
      }),
    [chips, comparisons, forms, options]
  );
  const select = useCallback(
    (pressed: string[]) => {
      const form = items.find(({ form: item }) => item.id === pressed[0])?.form;
      if (form) {
        onSelect(form);
      }
    },
    [items, onSelect]
  );
  if (items.length === 0 || awaitsRememberedTarget(view)) {
    return null;
  }
  const disabled = view.screen === "editing" && Boolean(view.busy);
  return (
    <div className="notion-destination-chips">
      <ToggleGroup
        aria-label={t("notionPane.destinationChips")}
        disabled={disabled}
        onValueChange={select}
        value={selectedId ? [selectedId] : []}
        className="notion-destination-chip-group"
      >
        {items.map(({ form, label, title }) => (
          <Toggle
            aria-label={title}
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
  );
}
