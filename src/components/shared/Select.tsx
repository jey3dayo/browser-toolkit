import { Combobox as BaseCombobox } from "@base-ui/react/combobox";
import { Select as BaseSelect } from "@base-ui/react/select";
import { cva, type VariantProps } from "class-variance-authority";
import { Fragment, type KeyboardEvent, useCallback } from "react";
import { Field } from "@/components/shared/Field";

export type SelectOption = {
  description?: React.ReactNode;
  disabled?: boolean;
  label: React.ReactNode;
  value: string | null;
};

export type SelectOptionGroup = {
  label: string;
  options: SelectOption[];
};

function isGroup(
  entry: SelectOption | SelectOptionGroup
): entry is SelectOptionGroup {
  return "options" in entry;
}

function flatOptions(
  entries: (SelectOption | SelectOptionGroup)[]
): SelectOption[] {
  return entries.flatMap((entry) => (isGroup(entry) ? entry.options : [entry]));
}

const selectTriggerVariants = cva("form-control mbu-select-trigger", {
  variants: {
    variant: {
      pattern: "pattern-input",
      token: "token-input",
    },
  },
});

export type SelectProps = Omit<
  React.ComponentProps<typeof BaseSelect.Root<string | null>>,
  "children" | "items" | "onValueChange" | "value"
> &
  VariantProps<typeof selectTriggerVariants> & {
    ariaDescribedBy?: string;
    ariaDisabled?: boolean;
    ariaInvalid?: boolean;
    ariaLabel?: string;
    ariaLabelledBy?: string;
    className?: string;
    onValueChange: (value: string | null) => void;
    options: (SelectOption | SelectOptionGroup)[];
    popupWidth?: "anchor" | "content";
    positionerSideOffset?: number;
    triggerId?: string;
    triggerTestId?: string;
    value: string | null;
  };

function SelectItem({ option }: { option: SelectOption }): React.JSX.Element {
  return (
    <BaseSelect.Item
      className="mbu-select-item"
      disabled={option.disabled}
      value={option.value}
    >
      {option.description ? (
        <span className="mbu-select-item-body">
          <BaseSelect.ItemText>{option.label}</BaseSelect.ItemText>
          <span className="mbu-select-item-description">
            {option.description}
          </span>
        </span>
      ) : (
        <BaseSelect.ItemText>{option.label}</BaseSelect.ItemText>
      )}
      <BaseSelect.ItemIndicator className="mbu-select-indicator">
        ✓
      </BaseSelect.ItemIndicator>
    </BaseSelect.Item>
  );
}

const optionKey = (option: SelectOption) =>
  option.value === null ? "null:" : `string:${option.value}`;

function SelectEntries({
  entries,
}: {
  entries: (SelectOption | SelectOptionGroup)[];
}): React.JSX.Element[] {
  return entries.map((entry, index) => {
    const previous = entries[index - 1];
    const separated =
      previous !== undefined && (isGroup(entry) || isGroup(previous));
    const body = isGroup(entry) ? (
      <BaseSelect.Group className="mbu-select-group">
        <BaseSelect.GroupLabel className="mbu-select-group-label">
          {entry.label}
        </BaseSelect.GroupLabel>
        {entry.options.map((option) => (
          <SelectItem key={optionKey(option)} option={option} />
        ))}
      </BaseSelect.Group>
    ) : (
      <SelectItem option={entry} />
    );
    const key = isGroup(entry) ? `group:${entry.label}` : optionKey(entry);
    return (
      <Fragment key={key}>
        {separated ? (
          <BaseSelect.Separator className="mbu-select-separator" />
        ) : null}
        {body}
      </Fragment>
    );
  });
}

export function Select({
  ariaDescribedBy,
  ariaDisabled,
  ariaInvalid,
  ariaLabel,
  ariaLabelledBy,
  className,
  onValueChange,
  options,
  popupWidth = "anchor",
  positionerSideOffset = 6,
  triggerId,
  triggerTestId,
  value,
  variant,
  ...rootProps
}: SelectProps): React.JSX.Element {
  return (
    <BaseSelect.Root
      items={flatOptions(options)}
      onValueChange={onValueChange}
      value={value}
      {...rootProps}
    >
      <BaseSelect.Trigger
        aria-describedby={ariaDescribedBy}
        aria-disabled={ariaDisabled}
        aria-invalid={ariaInvalid}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        className={selectTriggerVariants({ className, variant })}
        data-testid={triggerTestId}
        id={triggerId}
        type="button"
      >
        <BaseSelect.Value className="mbu-select-value" />
        <BaseSelect.Icon className="mbu-select-icon">▾</BaseSelect.Icon>
      </BaseSelect.Trigger>
      <BaseSelect.Portal>
        <BaseSelect.Positioner
          // alignItemWithTrigger の既定 true は window resize で popup を即座に close する
          // (@base-ui/react 1.8.0 の resize-close listener)。Arc/Dia は popup 寸法確定後に
          // resize を発火させるため必ず閉じてしまう。false で listener 自体を無効化する。
          alignItemWithTrigger={false}
          className="mbu-select-positioner"
          positionMethod="fixed"
          sideOffset={positionerSideOffset}
        >
          <BaseSelect.Popup
            className={
              popupWidth === "content"
                ? "mbu-select-popup mbu-select-popup--content"
                : "mbu-select-popup"
            }
          >
            <BaseSelect.List className="mbu-select-list">
              <SelectEntries entries={options} />
            </BaseSelect.List>
          </BaseSelect.Popup>
        </BaseSelect.Positioner>
      </BaseSelect.Portal>
    </BaseSelect.Root>
  );
}

type SearchSelectOption = {
  disabled?: boolean;
  label: React.ReactNode;
  text: string;
  value: string;
};

type SearchSelectProps = {
  disabled?: boolean;
  id: string;
  inputRef: React.Ref<HTMLInputElement>;
  label: string;
  onSearch: (query: string) => void;
  onSelect: (value: string) => void;
  optionClassName?: string;
  options: SearchSelectOption[];
  query: string;
};

function optionText(option: SearchSelectOption | null): string {
  return option?.text ?? "";
}

function optionValue(option: SearchSelectOption | null): string {
  return option?.value ?? "";
}

function preventSearchSubmit(event: KeyboardEvent<HTMLInputElement>): void {
  if (event.key === "Enter") {
    event.preventDefault();
  }
}

export function SearchSelect({
  disabled,
  id,
  inputRef,
  label,
  onSearch,
  onSelect,
  optionClassName,
  options,
  query,
}: SearchSelectProps): React.JSX.Element {
  const choose = useCallback(
    (option: SearchSelectOption | null) => {
      if (!disabled && option && !option.disabled) {
        onSelect(option.value);
      }
    },
    [disabled, onSelect]
  );
  return (
    <BaseCombobox.Root<SearchSelectOption>
      autoHighlight
      disabled={disabled}
      filter={null}
      inline
      inputValue={query}
      items={options}
      itemToStringLabel={optionText}
      itemToStringValue={optionValue}
      onInputValueChange={onSearch}
      onValueChange={choose}
      open
      value={null}
    >
      <Field htmlFor={id} label={label}>
        <BaseCombobox.Input
          className="form-control mbu-search-select-input"
          id={id}
          onKeyDown={preventSearchSubmit}
          ref={inputRef}
        />
      </Field>
      <BaseCombobox.List className="mbu-select-list">
        {options.map((option, index) => (
          <BaseCombobox.Item
            className={cva("mbu-select-item")({ className: optionClassName })}
            disabled={disabled || option.disabled}
            index={index}
            key={option.value}
            value={option}
          >
            {option.label}
          </BaseCombobox.Item>
        ))}
      </BaseCombobox.List>
    </BaseCombobox.Root>
  );
}
