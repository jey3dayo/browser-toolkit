import { cva, type VariantProps } from "class-variance-authority";

const checkboxLabelVariants = cva("", {
  defaultVariants: {
    variant: "inline",
  },
  variants: {
    variant: {
      inline: "checkbox-inline",
    },
  },
});

export type CheckboxInlineProps = Omit<
  React.InputHTMLAttributes<HTMLInputElement>,
  "className" | "type"
> &
  VariantProps<typeof checkboxLabelVariants> & {
    children: React.ReactNode;
    className?: string;
  };

export function CheckboxInline({
  children,
  className,
  variant,
  ...props
}: CheckboxInlineProps): React.JSX.Element {
  return (
    <label
      className={checkboxLabelVariants({ className, variant })}
      htmlFor={props.id}
    >
      <input {...props} type="checkbox" />
      {children}
    </label>
  );
}

export function Checkbox(
  props: Omit<React.InputHTMLAttributes<HTMLInputElement>, "type">
): React.JSX.Element {
  return <input {...props} type="checkbox" />;
}
