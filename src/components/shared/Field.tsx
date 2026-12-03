export type FieldProps = {
  children: React.ReactNode;
  htmlFor?: string;
  label: React.ReactNode;
  labelAccessory?: React.ReactNode;
  labelHidden?: boolean;
  labelId?: string;
};

export function Field({
  children,
  htmlFor,
  label,
  labelAccessory,
  labelHidden = false,
  labelId,
}: FieldProps): React.JSX.Element {
  const labelClassName = labelHidden
    ? "field-name mbu-visually-hidden"
    : "field-name";
  const labelName = htmlFor ? (
    <label className={labelClassName} htmlFor={htmlFor} id={labelId}>
      {label}
    </label>
  ) : (
    <span className={labelClassName} id={labelId}>
      {label}
    </span>
  );
  const labelElement = labelAccessory ? (
    <div className="field-row">
      {labelName}
      {labelAccessory}
    </div>
  ) : (
    labelName
  );

  return (
    <div className="field">
      {labelElement}
      {children}
    </div>
  );
}
