import type { Result } from "@praha/byethrow";
import {
  type ChangeEvent,
  type HTMLAttributes,
  useCallback,
  useId,
  useMemo,
} from "react";
import type { IconName } from "@/components/icon";
import { Checkbox, CheckboxInline } from "@/components/shared/Checkbox";
import { Field } from "@/components/shared/Field";
import { Input } from "@/components/shared/Input";
import { Textarea } from "@/components/shared/Textarea";
import { Hint } from "@/components/shared/Typography";
import { t } from "@/i18n";
import {
  NotionFieldLabel,
  notionPropertyIcon,
} from "@/popup/panes/notion/NotionFieldLabel";
import { NotionOptionField } from "@/popup/panes/notion/NotionOptionField";
import {
  NOTION_CONTACT_TEXT_LIMIT,
  NOTION_TEXT_LIMIT,
  type NotionError,
  type NotionProperty,
  type NotionPropertyValue,
} from "@/schemas/notion";

export type TextFieldProps = {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  error?: string;
  required?: boolean;
  type?: "text" | "url" | "date" | "email" | "tel";
  inputMode?: HTMLAttributes<HTMLInputElement>["inputMode"];
  maxLength?: number;
  hint?: string;
  icon?: IconName;
  inputRef?: React.Ref<HTMLInputElement>;
  labelHidden?: boolean;
  marked?: boolean;
  placeholder?: string;
  supplement?: React.ReactNode;
};

const TEXT_INPUT_ATTRIBUTES = {
  email: { maxLength: NOTION_CONTACT_TEXT_LIMIT, type: "email" },
  number: { inputMode: "decimal", type: "text" },
  phone_number: { maxLength: NOTION_CONTACT_TEXT_LIMIT, type: "tel" },
} satisfies Record<
  "email" | "number" | "phone_number",
  Pick<TextFieldProps, "inputMode" | "maxLength" | "type">
>;

export function NotionTextField({
  id,
  label,
  value,
  onChange,
  disabled,
  error,
  required,
  type = "text",
  inputMode,
  maxLength,
  hint,
  icon,
  inputRef,
  labelHidden,
  marked,
  placeholder,
  supplement,
}: TextFieldProps): React.JSX.Element {
  const errorId = `${id}-error`;
  const hintId = `${id}-hint`;
  const descriptions = [error ? errorId : "", hint ? hintId : ""]
    .filter(Boolean)
    .join(" ");
  return (
    <Field
      htmlFor={id}
      label={<NotionFieldLabel icon={icon} marked={marked} name={label} />}
      labelHidden={labelHidden}
    >
      <Input
        aria-describedby={descriptions || undefined}
        aria-invalid={error ? true : undefined}
        disabled={disabled}
        id={id}
        inputMode={inputMode}
        maxLength={
          maxLength ?? (type === "date" ? undefined : NOTION_TEXT_LIMIT)
        }
        onValueChange={onChange}
        placeholder={placeholder}
        ref={inputRef}
        required={required}
        type={type}
        value={value}
      />
      {hint ? <Hint id={hintId}>{hint}</Hint> : null}
      {supplement}
      {error ? (
        <Hint
          className="hint--danger"
          data-notion-save-target={id}
          id={errorId}
          role="alert"
        >
          {error}
        </Hint>
      ) : null}
    </Field>
  );
}

export type AdditionalFieldProps = {
  property: NotionProperty;
  entry: NotionPropertyValue | undefined;
  label?: string;
  labelHidden?: boolean;
  onChange: (value: NotionPropertyValue) => void;
  onCreateOption?: (
    property: NotionProperty,
    name: string
  ) => Promise<Result.Result<unknown, NotionError>>;
  disabled?: boolean;
  error?: string;
  required?: boolean;
  showTypeIcon?: boolean;
  supplement?: React.ReactNode;
};

export function AdditionalNotionField({
  property,
  entry,
  onChange,
  onCreateOption,
  disabled,
  error,
  required = false,
  label = property.name,
  labelHidden,
  showTypeIcon = false,
  supplement,
}: AdditionalFieldProps): React.JSX.Element | null {
  const id = useId();
  const { id: propertyId, type } = property;
  const marked = required && type !== "checkbox";
  const value = entry?.value;
  const text = typeof value === "string" ? value : "";
  const errorId = error ? `${id}-error` : undefined;
  const icon = showTypeIcon ? notionPropertyIcon(type) : undefined;
  const validation = {
    "aria-describedby": errorId,
    "aria-invalid": error ? true : undefined,
    "data-notion-save-target": error ? id : undefined,
  };

  const changeText = useCallback(
    (next: string | null) => {
      if (type !== "checkbox" && type !== "multi_select") {
        onChange({ propertyId, type, value: next ?? "" });
      }
    },
    [onChange, propertyId, type]
  );
  const changeCheckbox = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      onChange({
        propertyId,
        type: "checkbox",
        value: event.currentTarget.checked,
      });
    },
    [onChange, propertyId]
  );
  const changeRichText = useCallback(
    (event: ChangeEvent<HTMLTextAreaElement>) => {
      changeText(event.currentTarget.value);
    },
    [changeText]
  );
  const changeMultiple = useCallback(
    (next: string[]) =>
      onChange({ propertyId, type: "multi_select", value: next }),
    [onChange, propertyId]
  );

  const creatable = useMemo(
    () =>
      onCreateOption
        ? (name: string) => onCreateOption(property, name)
        : undefined,
    [onCreateOption, property]
  );

  switch (property.type) {
    case "title":
      return null;
    case "checkbox":
      if (icon) {
        return (
          <Field
            htmlFor={id}
            label={<NotionFieldLabel icon={icon} name={property.name} />}
          >
            <Checkbox
              {...validation}
              checked={value === true}
              disabled={disabled}
              id={id}
              onChange={changeCheckbox}
            />
            {supplement}
          </Field>
        );
      }
      return (
        <CheckboxInline
          {...validation}
          checked={value === true}
          disabled={disabled}
          id={id}
          onChange={changeCheckbox}
        >
          {property.name}
        </CheckboxInline>
      );
    case "date":
    case "files":
    case "url": {
      return (
        <NotionTextField
          disabled={disabled}
          error={error}
          icon={icon}
          id={id}
          label={property.name}
          labelHidden={labelHidden}
          marked={marked}
          onChange={changeText}
          required={marked}
          supplement={supplement}
          type={property.type === "date" ? "date" : "url"}
          value={text}
        />
      );
    }
    case "number":
    case "email":
    case "phone_number":
      return (
        <NotionTextField
          {...TEXT_INPUT_ATTRIBUTES[property.type]}
          disabled={disabled}
          error={error}
          icon={icon}
          id={id}
          label={property.name}
          labelHidden={labelHidden}
          marked={marked}
          onChange={changeText}
          required={marked}
          supplement={supplement}
          value={text}
        />
      );
    case "rich_text":
      return (
        <Field
          htmlFor={id}
          label={<NotionFieldLabel icon={icon} marked={marked} name={label} />}
          labelHidden={labelHidden}
        >
          <Textarea
            {...validation}
            disabled={disabled}
            id={id}
            maxLength={NOTION_TEXT_LIMIT}
            onChange={changeRichText}
            required={marked}
            rows={2}
            value={text}
            variant="pattern"
          />
          {supplement}
          {error ? (
            <Hint className="hint--danger" id={errorId} role="alert">
              {error}
            </Hint>
          ) : null}
        </Field>
      );
    case "multi_select":
      return (
        <NotionOptionField
          disabled={disabled}
          error={error}
          icon={icon}
          id={id}
          labelHidden={labelHidden}
          multiple
          onCreateOption={creatable}
          onSelect={changeMultiple}
          property={property}
          required={marked}
          selected={Array.isArray(value) ? value : []}
          supplement={supplement}
          unselectedLabel={t("notionPane.noSelection")}
        />
      );
    case "select":
      return (
        <NotionOptionField
          disabled={disabled}
          error={error}
          icon={icon}
          id={id}
          labelHidden={labelHidden}
          onCreateOption={creatable}
          onSelect={changeText}
          property={property}
          required={marked}
          selected={text}
          supplement={supplement}
          unselectedLabel={t("notionPane.noSelection")}
        />
      );
    case "status":
      return (
        <NotionOptionField
          disabled={disabled}
          error={error}
          icon={icon}
          id={id}
          labelHidden={labelHidden}
          onSelect={changeText}
          property={property}
          required={marked}
          selected={text}
          supplement={supplement}
          unselectedLabel={t("notionPane.noSelection")}
        />
      );
    default:
      return null;
  }
}
