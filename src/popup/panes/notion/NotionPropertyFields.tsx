import { useCallback, useId, useState } from "react";
import { Icon, type IconName } from "@/components/icon";
import { Button } from "@/components/shared/Button";
import { Stack } from "@/components/shared/Layout";
import { Hint } from "@/components/shared/Typography";
import { t } from "@/i18n";
import { notionPropertyIcon } from "@/popup/panes/notion/NotionFieldLabel";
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
import {
  isEmptyNotionValue,
  missingRequiredPropertyIds,
  orderNotionProperties,
} from "@/utils/notion_field_settings";

type NotionPropertyFieldsProps = {
  assignedIds: ReadonlySet<string>;
  cover?: NotionForm["coverSource"];
  coverMissing?: "absent" | "unavailable";
  fieldSettings?: NotionForm["fieldSettings"];
  messages: ReadonlyMap<string, string>;
  properties: NotionProperty[];
  reviewIds: ReadonlySet<string>;
  urlPropertyId?: string;
  input: NotionCreatePageInput;
  onChange: (input: NotionCreatePageInput) => void;
  errors?: NotionPropertyErrors;
  disabled?: boolean;
  onCreateOption?: AdditionalFieldProps["onCreateOption"];
  required?: boolean;
  titleRef?: React.Ref<HTMLInputElement>;
};

type AdditionalSection = {
  expanded: boolean;
  key: string;
  revealedIds: ReadonlySet<string>;
};

function urlFieldLabel(
  properties: NotionProperty[],
  urlPropertyId: string | undefined
): { icon: IconName; name: string } {
  if (!urlPropertyId) {
    return { icon: "link", name: t("settings.notion.titleLinkDestination") };
  }
  const column = properties.find(({ id }) => id === urlPropertyId);
  return column
    ? { icon: notionPropertyIcon(column.type), name: column.name }
    : { icon: "link", name: t("notionPane.url") };
}

export function NotionPropertyFields({
  assignedIds,
  cover,
  coverMissing,
  fieldSettings,
  messages,
  properties,
  reviewIds,
  urlPropertyId,
  input,
  onChange,
  errors,
  disabled,
  onCreateOption,
  required = false,
  titleRef,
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
  const titleProperty = properties.find(({ type }) => type === "title");
  const titleId = titleProperty?.id;
  const urlLabel = urlFieldLabel(properties, urlPropertyId);
  const storedUrlHint = urlPropertyId ? undefined : t("notionPane.titleLink");
  const urlHint = input.url ? storedUrlHint : t("notionPane.manualUrl");
  const titleMessage = titleId ? messages.get(titleId) : undefined;
  return (
    <Stack className="notion-fields" spacing="small">
      <NotionTextField
        disabled={disabled}
        error={errors?.title}
        hint={input.title ? undefined : t("notionPane.manualTitle")}
        icon={notionPropertyIcon("title")}
        id={`${id}-title`}
        inputRef={titleRef}
        label={titleProperty?.name ?? t("notionPane.title")}
        onChange={changeTitle}
        required={required}
        supplement={
          titleMessage ? <Hint role="status">{titleMessage}</Hint> : null
        }
        value={input.title}
      />
      <NotionTextField
        disabled={disabled}
        error={errors?.url}
        hint={urlHint}
        icon={urlLabel.icon}
        id={`${id}-url`}
        label={urlLabel.name}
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
        fieldSettings={fieldSettings}
        input={input}
        messages={messages}
        onChange={onChange}
        onCreateOption={onCreateOption}
        properties={properties}
        reviewIds={reviewIds}
        urlPropertyId={urlPropertyId}
      />
    </Stack>
  );
}

function NotionAdditionalFields({
  assignedIds,
  disabled,
  errors,
  fieldSettings,
  input,
  messages,
  onChange,
  onCreateOption,
  properties,
  reviewIds,
  urlPropertyId,
}: Omit<
  NotionPropertyFieldsProps,
  "cover" | "coverMissing" | "required" | "titleRef"
>): React.JSX.Element {
  const additional = orderNotionProperties(
    properties.filter(
      (property) => property.type !== "title" && property.id !== urlPropertyId
    ),
    fieldSettings
  );
  const settings = new Map(
    fieldSettings?.map((setting) => [setting.propertyId, setting])
  );
  const emptyRequiredIds = new Set(
    missingRequiredPropertyIds(properties, input.values, fieldSettings)
  );
  const mustShowIds = additional
    .filter(
      ({ id: propertyId }) =>
        settings.get(propertyId)?.hidden &&
        (errors?.properties.has(propertyId) ||
          reviewIds.has(propertyId) ||
          emptyRequiredIds.has(propertyId))
    )
    .map(({ id: propertyId }) => propertyId);
  const sectionKey = additional.map((property) => property.id).join("|");
  const [section, setSection] = useState<AdditionalSection>(() => ({
    expanded: false,
    key: sectionKey,
    revealedIds: new Set(mustShowIds),
  }));
  if (section.key !== sectionKey) {
    setSection({
      expanded: false,
      key: sectionKey,
      revealedIds: new Set(mustShowIds),
    });
  } else if (
    mustShowIds.some((propertyId) => !section.revealedIds.has(propertyId))
  ) {
    setSection({
      ...section,
      revealedIds: new Set([...section.revealedIds, ...mustShowIds]),
    });
  }
  const shown = additional.filter(
    ({ id: propertyId }) =>
      (assignedIds.has(propertyId) &&
        (!settings.get(propertyId)?.hidden ||
          section.revealedIds.has(propertyId))) ||
      (!assignedIds.has(propertyId) && messages.has(propertyId))
  );
  const collapsed = additional.filter(
    ({ id: propertyId }) =>
      !(assignedIds.has(propertyId) || messages.has(propertyId))
  );
  const collapsedHasError = collapsed.some((property) =>
    errors?.properties.has(property.id)
  );
  const showCollapsed = section.expanded || collapsedHasError;
  const toggleCollapsed = useCallback(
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
          ...(isEmptyNotionValue(next.value) ? [] : [next]),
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
      {shown.map((property) => (
        <NotionPreviewField
          disabled={disabled}
          entry={input.values.find(
            ({ propertyId }) => propertyId === property.id
          )}
          error={errors?.properties.get(property.id)}
          key={property.id}
          message={messages.get(property.id)}
          onChange={changeAdditional}
          onCreateOption={onCreateOption}
          onRemove={removeAdditional}
          property={property}
          required={settings.get(property.id)?.required}
        />
      ))}
      {collapsed.length > 0 ? (
        <>
          <Button
            aria-expanded={showCollapsed}
            className="notion-more-fields"
            onClick={toggleCollapsed}
            type="button"
          >
            <Icon
              aria-hidden="true"
              name={showCollapsed ? "chevron-down" : "chevron-right"}
              size={14}
            />
            {t(
              showCollapsed ? "notionPane.lessFields" : "notionPane.moreFields",
              { count: collapsed.length }
            )}
          </Button>
          {showCollapsed
            ? collapsed.map((property) => (
                <NotionPreviewField
                  key={property.id}
                  disabled={disabled}
                  entry={input.values.find(
                    ({ propertyId }) => propertyId === property.id
                  )}
                  error={errors?.properties.get(property.id)}
                  property={property}
                  onChange={changeAdditional}
                  onCreateOption={onCreateOption}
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
    <AdditionalNotionField
      {...field}
      showTypeIcon
      supplement={
        <>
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
        </>
      }
    />
  );
}
