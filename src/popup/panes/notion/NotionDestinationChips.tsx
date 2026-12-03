import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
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

function useIsTruncated(ref: React.RefObject<HTMLElement | null>): boolean {
  const [truncated, setTruncated] = useState(false);
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) {
      return;
    }
    const measure = () => setTruncated(node.scrollWidth > node.clientWidth);
    measure();
    if (typeof ResizeObserver === "undefined") {
      return;
    }
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [ref]);
  return truncated;
}

function DestinationToggle({
  item: { form, keep, main, name, title },
}: {
  item: DestinationChip;
}): React.JSX.Element {
  const mainRef = useRef<HTMLSpanElement>(null);
  const truncated = useIsTruncated(mainRef);
  return (
    <Toggle
      aria-label={name}
      className="notion-destination-chip"
      title={title ?? (truncated ? name : undefined)}
      value={form.id}
    >
      <span className="notion-destination-chip-label" ref={mainRef}>
        {main}
      </span>
      {keep ? (
        <span className="notion-destination-chip-keep">{keep}</span>
      ) : null}
    </Toggle>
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
          {items.map((item) => (
            <DestinationToggle item={item} key={item.form.id} />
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
