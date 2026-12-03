import { Field } from "@base-ui/react/field";
import { Radio } from "@base-ui/react/radio";
import { RadioGroup } from "@base-ui/react/radio-group";
import { cva } from "class-variance-authority";
import { Fieldset } from "@/components/shared/Fieldset";

const radioOptionsVariants = cva("mbu-radio-options");

type RadioFieldsetOption = {
  label: React.ReactNode;
  value: string;
};

type RadioFieldsetOptionGroup = {
  className?: string;
  options: RadioFieldsetOption[];
  testId?: string;
};

export type RadioFieldsetProps = {
  disabled?: boolean;
  groups: RadioFieldsetOptionGroup[];
  labelledBy?: string;
  legend?: React.ReactNode;
  name: string;
  onValueChange: (value: string) => Promise<void> | void;
  radioGroupClassName?: string;
  value: string;
};

export function RadioFieldset(props: RadioFieldsetProps): React.JSX.Element {
  return (
    <Field.Root disabled={props.disabled} name={props.name}>
      <Fieldset
        legend={props.legend}
        {...(props.labelledBy ? { "aria-labelledby": props.labelledBy } : {})}
        render={
          <RadioGroup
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
              <Field.Item key={option.value}>
                <Field.Label className="mbu-radio-label">
                  <Radio.Root className="mbu-radio-root" value={option.value}>
                    <Radio.Indicator className="mbu-radio-indicator" />
                  </Radio.Root>
                  {option.label}
                </Field.Label>
              </Field.Item>
            ))}
          </div>
        ))}
      </Fieldset>
    </Field.Root>
  );
}
