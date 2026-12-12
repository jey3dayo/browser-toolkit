import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@/components/icon";
import { Button } from "@/components/shared/Button";
import { Toggle, ToggleGroup } from "@/components/shared/Toggle";
import { t } from "@/i18n";
import { formsSharingDestination } from "@/popup/panes/notion/destinationLabel";
import { NotionDestinationIcon } from "@/popup/panes/notion/NotionDestinationIcon";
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
  const measure = useCallback(() => {
    const node = ref.current;
    if (node) {
      setTruncated(node.scrollWidth > node.clientWidth);
    }
  }, [ref]);
  useLayoutEffect(measure);
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node || typeof ResizeObserver === "undefined") {
      return;
    }
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [measure, ref]);
  return truncated;
}

function DestinationToggle({
  image,
  item: { form, icon, keep, main, name, title },
  onFocus,
  tabStop,
}: {
  image: HTMLImageElement | undefined;
  item: DestinationChip;
  onFocus: (id: string) => void;
  tabStop: boolean;
}): React.JSX.Element {
  const mainRef = useRef<HTMLSpanElement>(null);
  const truncated = useIsTruncated(mainRef);
  const focus = useCallback(() => onFocus(form.id), [form.id, onFocus]);
  return (
    <Toggle
      aria-label={name}
      className="notion-destination-chip notion-clip-focus-ring"
      onFocus={focus}
      tabIndex={tabStop ? 0 : -1}
      title={title ?? (truncated ? name : undefined)}
      value={form.id}
    >
      <NotionDestinationIcon icon={icon} image={image} />
      <span className="notion-destination-chip-label" data-chip-label={main}>
        <span ref={mainRef}>{main}</span>
      </span>
      {keep ? (
        <span className="notion-destination-chip-keep" data-chip-label={keep}>
          <span>{keep}</span>
        </span>
      ) : null}
    </Toggle>
  );
}

export function NotionDestinationChips({
  children,
  disabled,
  imageFor,
  items,
  onOther,
  onSelect,
  selectedId,
}: {
  children?: React.ReactNode;
  disabled: boolean;
  imageFor: (id: string) => HTMLImageElement | undefined;
  items: readonly DestinationChip[];
  onOther: () => void;
  onSelect: (form: NotionForm) => void;
  selectedId: string | undefined;
}): React.JSX.Element {
  const [focused, setFocused] = useState<string | null>(null);
  const tabStopId = [focused, selectedId, items[0]?.form.id].find((id) =>
    items.some(({ form }) => form.id === id)
  );
  const leave = useCallback((event: React.FocusEvent<HTMLElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget)) {
      setFocused(null);
    }
  }, []);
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
          onBlur={leave}
          onValueChange={select}
          value={selectedId ? [selectedId] : []}
          className="notion-destination-chip-group"
        >
          {items.map((item) => (
            <DestinationToggle
              image={imageFor(item.form.id)}
              item={item}
              key={item.form.id}
              onFocus={setFocused}
              tabStop={item.form.id === tabStopId}
            />
          ))}
        </ToggleGroup>
        <Button
          className="notion-destination-chip notion-clip-focus-ring"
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
