import { Field } from "@base-ui/react/field";
import { Radio } from "@base-ui/react/radio";
import { RadioGroup } from "@base-ui/react/radio-group";
import { cva } from "class-variance-authority";
import { useId } from "react";
import { Fieldset } from "@/components/shared/Fieldset";

const radioOptionsVariants = cva("mbu-radio-options");

type RadioFieldsetOption = {
  description?: React.ReactNode;
  label: React.ReactNode;
  value: string;
};

type RadioFieldsetOptionGroup = {
  className?: string;
  options: RadioFieldsetOption[];
  testId?: string;
};

export type RadioFieldsetProps = {
  describedBy?: string;
  disabled?: boolean;
  groups: RadioFieldsetOptionGroup[];
  legend: React.ReactNode;
  name: string;
  onValueChange: (value: string) => Promise<void> | void;
  radioGroupClassName?: string;
  value: string;
};

function RadioOptionItem({
  disabled,
  option,
}: {
  disabled?: boolean;
  option: RadioFieldsetOption;
}): React.JSX.Element {
  const id = useId();
  const nameId = `${id}-name`;
  const descriptionId = `${id}-description`;
  if (option.description) {
    return (
      <Field.Item>
        <Field.Label
          className="mbu-radio-label mbu-radio-label--described"
          data-disabled={disabled ? "" : undefined}
        >
          <Radio.Root
            aria-describedby={descriptionId}
            aria-labelledby={nameId}
            className="mbu-radio-root"
            value={option.value}
          >
            <Radio.Indicator className="mbu-radio-indicator" />
          </Radio.Root>
          <span className="mbu-radio-name" id={nameId}>
            {option.label}
          </span>
          <span className="mbu-radio-description" id={descriptionId}>
            {option.description}
          </span>
        </Field.Label>
      </Field.Item>
    );
  }
  return (
    <Field.Item>
      <Field.Label className="mbu-radio-label">
        <Radio.Root className="mbu-radio-root" value={option.value}>
          <Radio.Indicator className="mbu-radio-indicator" />
        </Radio.Root>
        {option.label}
      </Field.Label>
    </Field.Item>
  );
}

export function RadioFieldset(props: RadioFieldsetProps): React.JSX.Element {
  return (
    <Field.Root name={props.name}>
      <Fieldset
        legend={props.legend}
        render={
          <RadioGroup
            aria-describedby={props.describedBy}
            className={
              props.radioGroupClassName ??
              "mbu-radio-group mbu-radio-group--horizontal"
            }
            disabled={props.disabled}
            onValueChange={props.onValueChange}
            value={props.value}
          />
        }
      >
        {props.groups.map((group) => (
          <div
            className={radioOptionsVariants({ className: group.className })}
            data-testid={group.testId}
            key={group.options.map((option) => option.value).join(":")}
          >
            {group.options.map((option) => (
              <RadioOptionItem
                disabled={props.disabled}
                key={option.value}
                option={option}
              />
            ))}
          </div>
        ))}
      </Fieldset>
    </Field.Root>
  );
}
