import { Combobox } from "@base-ui/react/combobox";
import { type KeyboardEvent, type RefObject, useMemo, useRef } from "react";
import { Icon } from "@/components/icon";
import { Badge } from "@/components/shared/Badge";

type Choice = { id: string; name: string };
export type ChoiceGroup = { id: string; name: string; items: Choice[] };

type ChoiceSelectProps = {
  disabled?: boolean;
  emptyMessage: string;
  errorId?: string;
  groups?: ChoiceGroup[];
  id: string;
  options: Choice[];
  placeholder: string;
} & (
  | {
      getRemoveLabel: (name: string) => string;
      multiple: true;
      selected: string[];
      onSelect: (value: string[]) => void;
    }
  | {
      clearLabel: string;
      showLabel: string;
      multiple?: false;
      selected: string;
      onSelect: (value: string | null) => void;
    }
);

const choiceAccessors = {
  getLabel: (choice: Choice) => choice.name,
  getValue: (choice: Choice) => choice.id,
};

function preventSubmit(event: KeyboardEvent<HTMLInputElement>): void {
  if (event.key === "Enter") {
    event.preventDefault();
  }
}

function ChoiceRow(choice: Choice) {
  return (
    <Combobox.Item
      className="mbu-select-item"
      key={choice.id}
      value={choice.id}
    >
      {choice.name}
      <Combobox.ItemIndicator
        aria-hidden="true"
        className="mbu-select-indicator"
      >
        ✓
      </Combobox.ItemIndicator>
    </Combobox.Item>
  );
}

function ChoicePopup({
  anchor,
  emptyMessage,
  grouped,
}: {
  anchor?: RefObject<HTMLElement | null>;
  emptyMessage: string;
  grouped?: boolean;
}): React.JSX.Element {
  return (
    <Combobox.Portal>
      <Combobox.Positioner
        anchor={anchor}
        className="mbu-select-positioner"
        positionMethod="fixed"
        sideOffset={6}
      >
        <Combobox.Popup className="mbu-select-popup mbu-choice-select-popup">
          <Combobox.Empty>{emptyMessage}</Combobox.Empty>
          <Combobox.List className="mbu-select-list">
            {grouped
              ? (group: ChoiceGroup) => (
                  <Combobox.Group items={group.items} key={group.id}>
                    <Combobox.GroupLabel className="mbu-choice-select-group">
                      {group.name}
                    </Combobox.GroupLabel>
                    <Combobox.Collection>{ChoiceRow}</Combobox.Collection>
                  </Combobox.Group>
                )
              : ChoiceRow}
          </Combobox.List>
        </Combobox.Popup>
      </Combobox.Positioner>
    </Combobox.Portal>
  );
}

export function ChoiceSelect(props: ChoiceSelectProps): React.JSX.Element {
  const { disabled, errorId, id, emptyMessage, options, groups, placeholder } =
    props;
  const items = useMemo(
    () =>
      Combobox.createItems(groups?.length ? groups : options, choiceAccessors),
    [groups, options]
  );
  const chipsFrame = useRef<HTMLDivElement | null>(null);
  const input = (
    <Combobox.Input
      aria-describedby={errorId}
      className={
        props.multiple ? "mbu-choice-select-chips-input" : "form-control"
      }
      aria-invalid={errorId ? true : undefined}
      id={id}
      onKeyDown={preventSubmit}
      placeholder={placeholder}
    />
  );
  if (props.multiple) {
    const { onSelect, selected } = props;
    const choices = selected.flatMap((optionId) => {
      const option = options.find((choice) => choice.id === optionId);
      return option ? [option] : [];
    });
    return (
      <Combobox.Root<string, true, Choice>
        autoHighlight
        disabled={disabled}
        items={items}
        multiple
        onValueChange={onSelect}
        value={selected}
      >
        <Combobox.Chips className="mbu-choice-select-chips" ref={chipsFrame}>
          {choices.map((choice) => (
            <Combobox.Chip key={choice.id}>
              <Badge variant="chipSoft">
                <span>{choice.name}</span>
                <Combobox.ChipRemove
                  aria-label={props.getRemoveLabel(choice.name)}
                  className="mbu-choice-select-remove"
                  tabIndex={0}
                  type="button"
                >
                  <Icon aria-hidden="true" name="close" size={12} />
                </Combobox.ChipRemove>
              </Badge>
            </Combobox.Chip>
          ))}
          {input}
        </Combobox.Chips>
        <ChoicePopup anchor={chipsFrame} emptyMessage={emptyMessage} />
      </Combobox.Root>
    );
  }
  const { onSelect, selected } = props;
  return (
    <Combobox.Root<string, false, Choice>
      autoHighlight
      disabled={disabled}
      items={items}
      onValueChange={onSelect}
      value={selected || null}
    >
      <Combobox.InputGroup className="mbu-choice-select-input">
        {input}
        <Combobox.Clear
          aria-label={props.clearLabel}
          className="mbu-choice-select-remove"
          tabIndex={0}
          type="button"
        >
          <Icon aria-hidden="true" name="close" size={14} />
        </Combobox.Clear>
        <Combobox.Trigger
          aria-label={props.showLabel}
          className="mbu-choice-select-remove"
          type="button"
        >
          <Icon aria-hidden="true" name="chevron-down" size={16} />
        </Combobox.Trigger>
      </Combobox.InputGroup>
      <ChoicePopup
        emptyMessage={emptyMessage}
        grouped={Boolean(groups?.length)}
      />
    </Combobox.Root>
  );
}
