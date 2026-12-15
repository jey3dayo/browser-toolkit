import { Combobox } from "@base-ui/react/combobox";
import {
  type KeyboardEvent,
  type RefObject,
  useCallback,
  useMemo,
  useRef,
  useState,
} from "react";
import { Icon } from "@/components/icon";
import { Badge } from "@/components/shared/Badge";
import type { NotionOptionColor } from "@/schemas/notion";

export type Choice = {
  color?: NotionOptionColor;
  id: string;
  name: string;
};
export type ChoiceGroup = { id: string; name: string; items: Choice[] };
type ChoiceCreate = {
  getLabel: (name: string) => string;
  onRequest: (name: string) => void;
};

const CREATE_ID = "__choice-select-create__";

type ChoiceSelectProps = {
  create?: ChoiceCreate;
  disabled?: boolean;
  emptyMessage: string;
  errorId?: string;
  groups?: ChoiceGroup[];
  id: string;
  options: Choice[];
  placeholder: string;
  required?: boolean;
  valuePill?: boolean;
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

function optionColor(choice: Choice): NotionOptionColor {
  return choice.color ?? "default";
}

function ChoiceRow(choice: Choice) {
  if (choice.id === CREATE_ID) {
    return (
      <Combobox.Item
        className="mbu-select-item mbu-choice-select-create"
        key={choice.id}
        value={choice.id}
      >
        <Icon aria-hidden="true" name="plus" size={14} />
        <span className="mbu-choice-select-create-label">{choice.name}</span>
      </Combobox.Item>
    );
  }
  return (
    <Combobox.Item
      className="mbu-select-item"
      key={choice.id}
      value={choice.id}
    >
      <span className="mbu-choice-select-item-label">
        <span
          aria-hidden="true"
          className="option-dot"
          data-option-color={optionColor(choice)}
        />
        <span className="mbu-choice-select-item-name">{choice.name}</span>
      </span>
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

function getChoiceName(choice: Choice): string {
  return choice.name;
}

export function ChoiceSelect(props: ChoiceSelectProps): React.JSX.Element {
  const {
    create,
    disabled,
    errorId,
    id,
    emptyMessage,
    options,
    groups,
    placeholder,
    required,
    valuePill,
  } = props;
  const selectedChoice = props.multiple
    ? undefined
    : options.find((choice) => choice.id === props.selected);
  const selectedLabel = selectedChoice?.name ?? "";
  const [inputText, setInputText] = useState(selectedLabel);
  const [syncedLabel, setSyncedLabel] = useState(selectedLabel);
  if (syncedLabel !== selectedLabel) {
    setSyncedLabel(selectedLabel);
    setInputText(selectedLabel);
  }
  const actionsRef = useRef<Combobox.Root.Actions | null>(null);
  const { contains } = Combobox.useFilter({
    multiple: props.multiple === true,
    value: props.multiple ? undefined : props.selected,
  });
  const typed = inputText.trim();
  const typedKey = typed.toLowerCase();
  const createLabel =
    create &&
    typed !== "" &&
    !options.some((choice) => choice.name.trim().toLowerCase() === typedKey)
      ? create.getLabel(typed)
      : null;
  const items = useMemo(() => {
    if (!create) {
      return Combobox.createItems(
        groups?.length ? groups : options,
        choiceAccessors
      );
    }
    return Combobox.createItems(
      createLabel === null
        ? options
        : [...options, { id: CREATE_ID, name: createLabel }],
      choiceAccessors
    );
  }, [create, createLabel, groups, options]);
  const filter = useCallback(
    (choice: Choice, query: string, itemToString?: (item: Choice) => string) =>
      choice.id === CREATE_ID ||
      contains(choice, query, itemToString ?? getChoiceName),
    [contains]
  );
  const createProps = create
    ? { filter, inputValue: inputText, onInputValueChange: setInputText }
    : {};
  const changeValue = useCallback(
    (
      value: string | string[] | null,
      details: Combobox.Root.ChangeEventDetails
    ) => {
      const picksCreate = Array.isArray(value)
        ? value.includes(CREATE_ID)
        : value === CREATE_ID;
      if (picksCreate) {
        details.cancel();
        create?.onRequest(typed);
        setInputText("");
        actionsRef.current?.close();
      } else if (props.multiple) {
        if (Array.isArray(value)) {
          props.onSelect(value);
        }
      } else if (!Array.isArray(value)) {
        props.onSelect(value);
      }
    },
    [create, props.multiple, props.onSelect, typed]
  );
  const chipsFrame = useRef<HTMLDivElement | null>(null);
  const input = (
    <Combobox.Input
      aria-describedby={errorId}
      aria-required={required ? true : undefined}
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
    const { selected } = props;
    const choices = selected.flatMap((optionId) => {
      const option = options.find((choice) => choice.id === optionId);
      return option ? [option] : [];
    });
    return (
      <Combobox.Root<string, true, Choice>
        {...createProps}
        actionsRef={actionsRef}
        autoHighlight
        disabled={disabled}
        items={items}
        multiple
        onValueChange={changeValue}
        value={selected}
      >
        <Combobox.Chips className="mbu-choice-select-chips" ref={chipsFrame}>
          {choices.map((choice) => (
            <Combobox.Chip key={choice.id}>
              <Badge
                data-option-color={optionColor(choice)}
                variant="chipOption"
              >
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
  const { selected } = props;
  return (
    <Combobox.Root<string, false, Choice>
      {...createProps}
      actionsRef={actionsRef}
      autoHighlight
      disabled={disabled}
      items={items}
      onValueChange={changeValue}
      value={selected || null}
    >
      <Combobox.InputGroup
        className="mbu-choice-select-input"
        data-value-pill={valuePill && selectedChoice ? "" : undefined}
      >
        {input}
        {valuePill && selectedChoice ? (
          <Badge
            aria-hidden="true"
            className="mbu-choice-select-pill"
            data-option-color={optionColor(selectedChoice)}
            variant="chipOption"
          >
            <span>{selectedChoice.name}</span>
          </Badge>
        ) : null}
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
        grouped={!create && Boolean(groups?.length)}
      />
    </Combobox.Root>
  );
}
