import { useCallback, useId, useState } from "react";
import { Icon } from "@/components/icon";
import { Button } from "@/components/shared/Button";
import { Stack } from "@/components/shared/Layout";
import { Hint } from "@/components/shared/Typography";
import { t } from "@/i18n";
import {
  type AdditionalFieldProps,
  AdditionalNotionField,
  NotionTextField,
  type TextFieldProps,
} from "@/popup/panes/notion/NotionPropertyInputs";
import type { NotionPropertyErrors } from "@/popup/panes/notion/notionPropertyValues";
import type {
  NotionCreatePageInput,
  NotionForm,
  NotionProperty,
  NotionPropertyValue,
} from "@/schemas/notion";

type NotionPropertyFieldsProps = {
  assignedIds: ReadonlySet<string>;
  cover?: NotionForm["coverSource"];
  coverMissing?: "absent" | "unavailable";
  messages: ReadonlyMap<string, string>;
  properties: NotionProperty[];
  urlPropertyId?: string;
  input: NotionCreatePageInput;
  onChange: (input: NotionCreatePageInput) => void;
  errors?: NotionPropertyErrors;
  disabled?: boolean;
  required?: boolean;
};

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
  return true;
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
  assignedIds,
  cover,
  coverMissing,
  messages,
  properties,
  urlPropertyId,
  input,
  onChange,
  errors,
  disabled,
  required = false,
}: NotionPropertyFieldsProps): React.JSX.Element {
  const id = useId();
  const changeTitle = useCallback(
    (title: string) => onChange({ ...input, title }),
    [input, onChange]
  );
  const changeUrl = useCallback(
    (url: string) => onChange({ ...input, url }),
    [input, onChange]
  );
  const changeCover = useCallback(
    (coverUrl: string) => onChange({ ...input, coverUrl }),
    [input, onChange]
  );
  const titleId = properties.find(({ type }) => type === "title")?.id;
  const storedUrlHint = urlPropertyId ? undefined : t("notionPane.titleLink");
  const urlHint = input.url ? storedUrlHint : t("notionPane.manualUrl");
  return (
    <Stack className="notion-fields" spacing="small">
      <NotionTextField
        disabled={disabled}
        error={errors?.title}
        hint={input.title ? undefined : t("notionPane.manualTitle")}
        icon="type"
        id={`${id}-title`}
        label={t("notionPane.title")}
        onChange={changeTitle}
        required={required}
        value={input.title}
      />
      {titleId && messages.get(titleId) ? (
        <Hint role="status">{messages.get(titleId)}</Hint>
      ) : null}
      <NotionTextField
        disabled={disabled}
        error={errors?.url}
        hint={urlHint}
        icon="link"
        id={`${id}-url`}
        label={t("notionPane.url")}
        onChange={changeUrl}
        required={required}
        type="url"
        value={input.url}
      />
      {cover ? (
        <NotionCoverField
          disabled={disabled}
          error={errors?.cover}
          id={`${id}-cover`}
          missing={coverMissing}
          onChange={changeCover}
          value={input.coverUrl ?? ""}
        />
      ) : null}
      <NotionAdditionalFields
        assignedIds={assignedIds}
        disabled={disabled}
        errors={errors}
        input={input}
        messages={messages}
        onChange={onChange}
        properties={properties}
        urlPropertyId={urlPropertyId}
      />
    </Stack>
  );
}

function NotionAdditionalFields({
  assignedIds,
  disabled,
  errors,
  input,
  messages,
  onChange,
  properties,
  urlPropertyId,
}: Omit<
  NotionPropertyFieldsProps,
  "cover" | "coverMissing" | "required"
>): React.JSX.Element {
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
  const isPrimary = ({ id: propertyId }: NotionProperty) =>
    section.primaryIds.has(propertyId) ||
    messages.has(propertyId) ||
    assignedIds.has(propertyId);
  const primary = additional.filter(isPrimary);
  const hidden = additional.filter((property) => !isPrimary(property));
  const hiddenHasError = hidden.some((property) =>
    errors?.properties.has(property.id)
  );
  const showHidden = section.expanded || hiddenHasError;
  const toggleHidden = useCallback(
    () =>
      setSection((current) => ({ ...current, expanded: !current.expanded })),
    []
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
  const removeAdditional = useCallback(
    (propertyId: string) =>
      onChange({
        ...input,
        values: input.values.filter((entry) => entry.propertyId !== propertyId),
      }),
    [input, onChange]
  );
  return (
    <>
      {primary.map((property) => (
        <NotionPreviewField
          disabled={disabled}
          entry={input.values.find(
            ({ propertyId }) => propertyId === property.id
          )}
          error={errors?.properties.get(property.id)}
          key={property.id}
          message={messages.get(property.id)}
          onChange={changeAdditional}
          onRemove={removeAdditional}
          property={property}
        />
      ))}
      {hidden.length > 0 ? (
        <>
          <Button
            aria-expanded={showHidden}
            className="notion-more-fields"
            onClick={toggleHidden}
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
                <NotionPreviewField
                  key={property.id}
                  disabled={disabled}
                  entry={input.values.find(
                    ({ propertyId }) => propertyId === property.id
                  )}
                  error={errors?.properties.get(property.id)}
                  property={property}
                  onChange={changeAdditional}
                  onRemove={removeAdditional}
                />
              ))
            : null}
        </>
      ) : null}
    </>
  );
}

function NotionCoverField({
  missing,
  ...field
}: Pick<TextFieldProps, "disabled" | "error" | "id" | "onChange" | "value"> & {
  missing: NotionPropertyFieldsProps["coverMissing"];
}): React.JSX.Element {
  const hints = {
    absent: "notionPane.coverFallback",
    unavailable: "notionPane.coverUnavailable",
  } as const;
  const hint = t(missing ? hints[missing] : "notionPane.coverOmitted");
  return (
    <NotionTextField
      {...field}
      hint={field.value ? undefined : hint}
      icon="image"
      label={t("notionPane.cover")}
      type="url"
    />
  );
}

function NotionPreviewField({
  message,
  onRemove,
  ...field
}: AdditionalFieldProps & {
  message?: string;
  onRemove: (propertyId: string) => void;
}): React.JSX.Element {
  const { id, type, name } = field.property;
  const omit = useCallback(() => onRemove(id), [id, onRemove]);
  return (
    <Stack spacing="small">
      <AdditionalNotionField {...field} showTypeIcon />
      {type === "checkbox" && field.entry ? (
        <Button
          aria-label={t("settings.notion.removeDefault", { name })}
          disabled={field.disabled}
          onClick={omit}
          size="small"
          type="button"
          variant="ghost"
        >
          {t("notionPane.omitValue")}
        </Button>
      ) : null}
      {message ? <Hint role="status">{message}</Hint> : null}
    </Stack>
  );
}
