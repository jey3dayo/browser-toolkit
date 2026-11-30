import { Select as BaseSelect } from "@base-ui/react/select";
import { cva, type VariantProps } from "class-variance-authority";

export type SelectOption = {
  disabled?: boolean;
  label: React.ReactNode;
  value: string | null;
};

const selectTriggerVariants = cva("", {
  variants: {
    variant: {
      pattern: "pattern-input mbu-select-trigger",
      token: "token-input mbu-select-trigger",
    },
  },
});

export type SelectProps = Omit<
  React.ComponentProps<typeof BaseSelect.Root<string | null>>,
  "children" | "items" | "onValueChange" | "value"
> &
  VariantProps<typeof selectTriggerVariants> & {
    ariaDescribedBy?: string;
    ariaInvalid?: boolean;
    ariaLabel?: string;
    ariaLabelledBy?: string;
    className?: string;
    onValueChange: (value: string | null) => void;
    options: SelectOption[];
    positionerSideOffset?: number;
    triggerId?: string;
    triggerTestId?: string;
    value: string | null;
  };

export function Select({
  ariaDescribedBy,
  ariaInvalid,
  ariaLabel,
  ariaLabelledBy,
  className,
  onValueChange,
  options,
  positionerSideOffset = 6,
  triggerId,
  triggerTestId,
  value,
  variant,
  ...rootProps
}: SelectProps): React.JSX.Element {
  return (
    <BaseSelect.Root
      items={options}
      onValueChange={onValueChange}
      value={value}
      {...rootProps}
    >
      <BaseSelect.Trigger
        aria-describedby={ariaDescribedBy}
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
          <BaseSelect.Popup className="mbu-select-popup">
            <BaseSelect.List className="mbu-select-list">
              {options.map((option) => (
                <BaseSelect.Item
                  className="mbu-select-item"
                  disabled={option.disabled}
                  key={
                    option.value === null ? "null:" : `string:${option.value}`
                  }
                  value={option.value}
                >
                  <BaseSelect.ItemText>{option.label}</BaseSelect.ItemText>
                  <BaseSelect.ItemIndicator className="mbu-select-indicator">
                    ✓
                  </BaseSelect.ItemIndicator>
                </BaseSelect.Item>
              ))}
            </BaseSelect.List>
          </BaseSelect.Popup>
        </BaseSelect.Positioner>
      </BaseSelect.Portal>
    </BaseSelect.Root>
  );
}
