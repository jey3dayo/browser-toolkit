import { type ChangeEvent, useCallback, useId, useState } from "react";
import { Icon } from "@/components/icon";
import { Button } from "@/components/shared/Button";
import { CheckboxInline } from "@/components/shared/Checkbox";
import { Field } from "@/components/shared/Field";
import { Fieldset } from "@/components/shared/Fieldset";
import { Input } from "@/components/shared/Input";
import { Stack } from "@/components/shared/Layout";
import { Select } from "@/components/shared/Select";
import { Textarea } from "@/components/shared/Textarea";
import { Hint } from "@/components/shared/Typography";
import { t } from "@/i18n";
import type { NotionPropertyErrors } from "@/popup/panes/notion/notionPropertyValues";
import {
  NOTION_TEXT_LIMIT,
  type NotionCreatePageInput,
  type NotionProperty,
  type NotionPropertyValue,
} from "@/schemas/notion";

type NotionPropertyFieldsProps = {
  properties: NotionProperty[];
  urlPropertyId?: string;
  input: NotionCreatePageInput;
  onChange: (input: NotionCreatePageInput) => void;
  errors?: NotionPropertyErrors;
  disabled?: boolean;
  required?: boolean;
};

type TextFieldProps = {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  error?: string;
  required?: boolean;
  type?: "text" | "url" | "date";
  hint?: string;
};

export function NotionTextField({
  id,
  label,
  value,
  onChange,
  disabled,
  error,
  required,
  type = "text",
  hint,
}: TextFieldProps): React.JSX.Element {
  const errorId = `${id}-error`;
  const hintId = `${id}-hint`;
  const descriptions = [error ? errorId : "", hint ? hintId : ""]
    .filter(Boolean)
    .join(" ");
  return (
    <Field htmlFor={id} label={label}>
      <Input
        aria-describedby={descriptions || undefined}
        aria-invalid={error ? true : undefined}
        disabled={disabled}
        id={id}
        maxLength={type === "date" ? undefined : NOTION_TEXT_LIMIT}
        onValueChange={onChange}
        required={required}
        type={type}
        value={value}
      />
      {hint ? <Hint id={hintId}>{hint}</Hint> : null}
      {error ? (
        <Hint className="hint--danger" id={errorId} role="alert">
          {error}
        </Hint>
      ) : null}
    </Field>
  );
}

type AdditionalFieldProps = {
  property: NotionProperty;
  entry: NotionPropertyValue | undefined;
  unselectedLabel?: string;
  onChange: (value: NotionPropertyValue) => void;
  disabled?: boolean;
  error?: string;
};

export function AdditionalNotionField({
  property,
  entry,
  onChange,
  disabled,
  error,
  unselectedLabel = t("notionPane.noSelection"),
}: AdditionalFieldProps): React.JSX.Element | null {
  const id = useId();
  const { id: propertyId, type } = property;
  const value = entry?.value;
  const text = typeof value === "string" ? value : "";
  const errorId = error ? `${id}-error` : undefined;
  const validation = {
    "aria-describedby": errorId,
    "aria-invalid": error ? true : undefined,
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
    (event: ChangeEvent<HTMLInputElement>) => {
      const selected = Array.isArray(value) ? value : [];
      const option = event.currentTarget.value;
      onChange({
        propertyId,
        type: "multi_select",
        value: event.currentTarget.checked
          ? [...selected, option]
          : selected.filter((current) => current !== option),
      });
    },
    [onChange, propertyId, value]
  );

  switch (property.type) {
    case "title":
      return null;
    case "checkbox":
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
    case "url": {
      return (
        <NotionTextField
          disabled={disabled}
          error={error}
          id={id}
          label={property.name}
          onChange={changeText}
          type={property.type}
          value={text}
        />
      );
    }
    case "rich_text":
      return (
        <Field htmlFor={id} label={property.name}>
          <Textarea
            {...validation}
            disabled={disabled}
            id={id}
            maxLength={NOTION_TEXT_LIMIT}
            onChange={changeRichText}
            rows={2}
            value={text}
          />
          {error ? (
            <Hint className="hint--danger" id={errorId} role="alert">
              {error}
            </Hint>
          ) : null}
        </Field>
      );
    case "multi_select": {
      const selected = Array.isArray(value) ? value : [];
      return (
        <Fieldset
          aria-describedby={errorId}
          disabled={disabled}
          legend={property.name}
          spacing="stack"
        >
          {property.options.map((option) => (
            <CheckboxInline
              checked={selected.includes(option.id)}
              key={option.id}
              onChange={changeMultiple}
              value={option.id}
            >
              {option.name}
            </CheckboxInline>
          ))}
          {error ? (
            <Hint className="hint--danger" id={errorId} role="alert">
              {error}
            </Hint>
          ) : null}
        </Fieldset>
      );
    }
    case "select":
    case "status": {
      return (
        <Field htmlFor={id} label={property.name}>
          <Select
            ariaDescribedBy={errorId}
            ariaInvalid={validation["aria-invalid"]}
            className="notion-select-trigger"
            disabled={disabled}
            options={[
              { label: unselectedLabel, value: null },
              ...property.options.map((option) => ({
                label: option.name,
                value: option.id,
              })),
            ]}
            onValueChange={changeText}
            triggerId={id}
            value={text || null}
            variant="pattern"
          />
          {error ? (
            <Hint className="hint--danger" id={errorId} role="alert">
              {error}
            </Hint>
          ) : null}
        </Field>
      );
    }
    default:
      return null;
  }
}

const PRIMARY_PROPERTY_LIMIT = 3;

function hasInitialValue(entry: NotionPropertyValue | undefined): boolean {
  if (!entry) {
    return false;
  }
  if (typeof entry.value === "string") {
    return entry.value.trim() !== "";
  }
  if (Array.isArray(entry.value)) {
    return entry.value.length > 0;
  }
  return entry.value === true;
}

function primaryPropertyIds(
  additional: NotionProperty[],
  input: NotionCreatePageInput
): Set<string> {
  return new Set(
    additional
      .filter(
        (property, index) =>
          index < PRIMARY_PROPERTY_LIMIT ||
          hasInitialValue(
            input.values.find(({ propertyId }) => propertyId === property.id)
          )
      )
      .map((property) => property.id)
  );
}

type AdditionalSection = {
  expanded: boolean;
  key: string;
  primaryIds: Set<string>;
};

export function NotionPropertyFields({
  properties,
  urlPropertyId,
  input,
  onChange,
  errors,
  disabled,
  required = false,
}: NotionPropertyFieldsProps): React.JSX.Element {
  const id = useId();
  const additional = properties.filter(
    (property) => property.type !== "title" && property.id !== urlPropertyId
  );
  const sectionKey = additional.map((property) => property.id).join("|");
  const [section, setSection] = useState<AdditionalSection>(() => ({
    expanded: false,
    key: sectionKey,
    primaryIds: primaryPropertyIds(additional, input),
  }));
  if (section.key !== sectionKey) {
    setSection({
      expanded: false,
      key: sectionKey,
      primaryIds: primaryPropertyIds(additional, input),
    });
  }
  const primary = additional.filter((property) =>
    section.primaryIds.has(property.id)
  );
  const hidden = additional.filter(
    (property) => !section.primaryIds.has(property.id)
  );
  const hiddenHasError = hidden.some((property) =>
    errors?.properties.has(property.id)
  );
  const showHidden = section.expanded || hiddenHasError;
  const toggleHidden = useCallback(
    () =>
      setSection((current) => ({ ...current, expanded: !current.expanded })),
    []
  );
  const changeTitle = useCallback(
    (title: string) => onChange({ ...input, title }),
    [input, onChange]
  );
  const changeUrl = useCallback(
    (url: string) => onChange({ ...input, url }),
    [input, onChange]
  );
  const changeAdditional = useCallback(
    (next: NotionPropertyValue) =>
      onChange({
        ...input,
        values: [
          ...input.values.filter(
            ({ propertyId }) => propertyId !== next.propertyId
          ),
          next,
        ],
      }),
    [input, onChange]
  );
  return (
    <Stack className="notion-fields" spacing="small">
      <NotionTextField
        disabled={disabled}
        error={errors?.title}
        id={`${id}-title`}
        label={t("notionPane.title")}
        onChange={changeTitle}
        required={required}
        value={input.title}
      />
      <NotionTextField
        disabled={disabled}
        error={errors?.url}
        hint={urlPropertyId ? undefined : t("notionPane.titleLink")}
        id={`${id}-url`}
        label={t("notionPane.url")}
        onChange={changeUrl}
        required={required}
        type="url"
        value={input.url}
      />
      {primary.map((property) => (
        <AdditionalNotionField
          key={property.id}
          disabled={disabled}
          entry={input.values.find(
            ({ propertyId }) => propertyId === property.id
          )}
          error={errors?.properties.get(property.id)}
          property={property}
          onChange={changeAdditional}
        />
      ))}
      {hidden.length > 0 ? (
        <>
          <Button
            aria-expanded={showHidden}
            className="notion-more-fields"
            onClick={toggleHidden}
            size="small"
            type="button"
          >
            <Icon
              aria-hidden="true"
              name={showHidden ? "chevron-down" : "chevron-right"}
              size={14}
            />
            {t(showHidden ? "notionPane.lessFields" : "notionPane.moreFields", {
              count: hidden.length,
            })}
          </Button>
          {showHidden
            ? hidden.map((property) => (
                <AdditionalNotionField
                  key={property.id}
                  disabled={disabled}
                  entry={input.values.find(
                    ({ propertyId }) => propertyId === property.id
                  )}
                  error={errors?.properties.get(property.id)}
                  property={property}
                  onChange={changeAdditional}
                />
              ))
            : null}
        </>
      ) : null}
    </Stack>
  );
}
