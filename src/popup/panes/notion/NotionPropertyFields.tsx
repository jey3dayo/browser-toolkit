import { useCallback, useId, useState } from "react";
import { Icon, type IconName } from "@/components/icon";
import { Button } from "@/components/shared/Button";
import { Stack } from "@/components/shared/Layout";
import { Hint } from "@/components/shared/Typography";
import { t } from "@/i18n";
import { notionPropertyIcon } from "@/popup/panes/notion/NotionFieldLabel";
import {
  type NotionImageMissing,
  NotionImageUrlField,
} from "@/popup/panes/notion/NotionImageUrlField";
import {
  type AdditionalFieldProps,
  AdditionalNotionField,
  NotionTextField,
} from "@/popup/panes/notion/NotionPropertyInputs";
import type { NotionClipDraft } from "@/popup/panes/notion/notionClipInput";
import type { EditingClip } from "@/popup/panes/notion/notionClipState";
import type { NotionPropertyErrors } from "@/popup/panes/notion/notionPropertyValues";
import type {
  NotionCreatePageInput,
  NotionForm,
  NotionProperty,
  NotionPropertyValue,
} from "@/schemas/notion";
import {
  isEmptyNotionValue,
  isUncheckedCheckbox,
  missingRequiredPropertyIds,
  orderNotionProperties,
} from "@/utils/notion_field_settings";

type NotionPropertyFieldsProps = {
  assignedIds: ReadonlySet<string>;
  cover?: NotionForm["coverSource"];
  coverMissing?: NotionClipDraft["coverMissing"];
  fieldSettings?: NotionForm["fieldSettings"];
  formId: NotionForm["id"];
  messages: ReadonlyMap<string, string>;
  missing: ReadonlyMap<string, NotionImageMissing>;
  properties: NotionProperty[];
  reviewIds: ReadonlySet<string>;
  urlPropertyId?: string;
  input: NotionCreatePageInput;
  onChange: (input: NotionCreatePageInput) => void;
  errors?: EditingClip["fields"];
  disabled?: boolean;
  onCreateOption?: AdditionalFieldProps["onCreateOption"];
  required?: boolean;
  titleRef?: React.Ref<HTMLInputElement>;
};

type AdditionalSection = {
  expanded: boolean | NotionPropertyErrors;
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
  formId,
  messages,
  missing,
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
  const urlHint = input.url ? undefined : t("notionPane.manualUrl");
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
        <NotionImageUrlField
          disabled={disabled}
          error={errors?.cover}
          icon="image"
          id={`${id}-cover`}
          key={formId}
          kind="cover"
          label={t("notionPane.cover")}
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
        formId={formId}
        input={input}
        messages={messages}
        missing={missing}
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
  formId,
  input,
  messages,
  missing,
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
  const collapsed = additional.filter(
    ({ id: propertyId }) =>
      !(assignedIds.has(propertyId) || messages.has(propertyId))
  );
  const revealCollapsed =
    errors?.submitted &&
    section.expanded !== true &&
    section.expanded !== errors &&
    collapsed.some((property) => errors.properties.has(property.id));
  if (section.key !== sectionKey) {
    setSection({
      expanded: false,
      key: sectionKey,
      revealedIds: new Set(mustShowIds),
    });
  } else if (
    revealCollapsed ||
    mustShowIds.some((propertyId) => !section.revealedIds.has(propertyId))
  ) {
    setSection({
      ...section,
      expanded: revealCollapsed || section.expanded,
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
  const showCollapsed = section.expanded === true;
  const toggleCollapsed = useCallback(
    () =>
      setSection((current) => ({
        ...current,
        expanded: current.expanded === true ? (errors ?? false) : true,
      })),
    [errors]
  );
  const changeAdditional = useCallback(
    (next: NotionPropertyValue) =>
      onChange({
        ...input,
        values: [
          ...input.values.filter(
            ({ propertyId }) => propertyId !== next.propertyId
          ),
          ...(isEmptyNotionValue(next.value) || isUncheckedCheckbox(next)
            ? []
            : [next]),
        ],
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
          formId={formId}
          key={property.id}
          message={messages.get(property.id)}
          missing={missing.get(property.id)}
          onChange={changeAdditional}
          onCreateOption={onCreateOption}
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
                  formId={formId}
                  property={property}
                  onChange={changeAdditional}
                  onCreateOption={onCreateOption}
                />
              ))
            : null}
        </>
      ) : null}
    </>
  );
}

function NotionPreviewField({
  formId,
  message,
  missing,
  ...field
}: AdditionalFieldProps & {
  formId: NotionForm["id"];
  message?: string;
  missing?: NotionImageMissing;
}): React.JSX.Element {
  const id = useId();
  const { property, entry, onChange } = field;
  const { id: propertyId } = property;
  const changeFile = useCallback(
    (value: string) => onChange({ propertyId, type: "files", value }),
    [onChange, propertyId]
  );
  const supplement = message ? <Hint role="status">{message}</Hint> : null;
  if (property.type === "files") {
    return (
      <NotionImageUrlField
        disabled={field.disabled}
        error={field.error}
        icon={notionPropertyIcon("files")}
        id={id}
        key={formId}
        kind="files"
        label={property.name}
        missing={missing}
        onChange={changeFile}
        required={field.required}
        supplement={supplement}
        value={entry?.type === "files" ? entry.value : ""}
      />
    );
  }
  return (
    <AdditionalNotionField {...field} showTypeIcon supplement={supplement} />
  );
}
