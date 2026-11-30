import {
  type TextSurfaceVariantProps,
  textSurfaceVariants,
} from "@/components/shared/textSurface";

export type TextareaProps = Omit<
  React.TextareaHTMLAttributes<HTMLTextAreaElement>,
  "className"
> &
  TextSurfaceVariantProps & {
    className?: string;
    ref?: React.Ref<HTMLTextAreaElement>;
  };

export function Textarea({
  className,
  ref,
  size,
  variant,
  ...props
}: TextareaProps): React.JSX.Element {
  const textSurfaceClassName = textSurfaceVariants({
    className,
    size,
    variant,
  });
  const usesFormControl =
    variant === "pattern" || variant === "prompt" || variant === "summary";
  const resolvedClassName = usesFormControl
    ? ["form-control", textSurfaceClassName].filter(Boolean).join(" ")
    : textSurfaceClassName;

  return <textarea className={resolvedClassName} ref={ref} {...props} />;
}
