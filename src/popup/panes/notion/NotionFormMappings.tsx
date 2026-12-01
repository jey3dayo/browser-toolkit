import { useCallback, useId, useState } from "react";
import { Icon } from "@/components/icon";
import { Button } from "@/components/shared/Button";
import { Field } from "@/components/shared/Field";
import { Fieldset } from "@/components/shared/Fieldset";
import { ButtonRow, Stack } from "@/components/shared/Layout";
import { Select } from "@/components/shared/Select";
import { Hint } from "@/components/shared/Typography";
import { t } from "@/i18n";
import {
  AdditionalNotionField,
  NotionTextField,
} from "@/popup/panes/notion/NotionPropertyInputs";
import type { NotionPropertyErrors } from "@/popup/panes/notion/notionPropertyValues";
import {
  type NotionCreatePageInput,
  type NotionFieldMapping,
  type NotionFieldSource,
  type NotionForm,
  type NotionProperty,
  type NotionPropertyValue,
  notionFieldSources,
} from "@/schemas/notion";

type NotionFormMappingsProps = {
  coverSource?: NotionForm["coverSource"];
  disabled: boolean;
  errors?: NotionPropertyErrors;
  fieldSources: NotionFieldMapping[];
  input: NotionCreatePageInput;
  onChange: (input: NotionCreatePageInput) => void;
  onCoverChange: (source: NotionForm["coverSource"]) => void;
  onSourceChange: (
    property: NotionProperty,
    source: NotionFieldSource | undefined
  ) => void;
  properties: NotionProperty[];
  urlColumn: React.ReactNode;
  urlPropertyId?: string;
};

function FieldSourceSelect({
  disabled,
  onChange,
  property,
  source,
}: {
  disabled: boolean;
  onChange: NotionFormMappingsProps["onSourceChange"];
  property: NotionProperty;
  source: NotionFieldSource;
}): React.JSX.Element {
  const options = notionFieldSources(property.type);
  const choose = useCallback(
    (value: string | null) => {
      const selected = options.find((option) => option === value);
      if (selected) {
        onChange(property, selected);
      }
    },
    [onChange, options, property]
  );
  return (
    <Select
      ariaLabel={t("settings.notion.fieldSource", { name: property.name })}
      disabled={disabled}
      onValueChange={choose}
      options={options.map((value) => ({
        label: t(`notionPane.source.${value}`),
        value,
      }))}
      value={source}
      variant="pattern"
    />
  );
}

function OptionalMapping({
  disabled,
  entry,
  error,
  onChange,
  onSourceChange,
  property,
  source,
}: {
  disabled: boolean;
  entry?: NotionPropertyValue;
  error?: string;
  onChange: (value: NotionPropertyValue) => void;
  onSourceChange: NotionFormMappingsProps["onSourceChange"];
  property: NotionProperty;
  source: NotionFieldSource;
}): React.JSX.Element {
  const remove = useCallback(
    () => onSourceChange(property, undefined),
    [onSourceChange, property]
  );
  const removeLabel = t("settings.notion.removeDefault", {
    name: property.name,
  });
  const titleFallback =
    property.type === "rich_text" && source === "page-title";
  return (
    <li className="notion-mapping-row">
      <Field
        label={property.name}
        labelAccessory={
          <Button
            aria-label={removeLabel}
            className="notion-mapping-remove"
            disabled={disabled}
            onClick={remove}
            title={removeLabel}
            type="button"
          >
            <Icon aria-hidden="true" name="close" size={14} />
          </Button>
        }
      >
        {null}
      </Field>
      <Stack spacing="small">
        <FieldSourceSelect
          disabled={disabled}
          onChange={onSourceChange}
          property={property}
          source={source}
        />
        {source === "fixed" || titleFallback ? (
          <AdditionalNotionField
            disabled={disabled}
            entry={entry}
            error={error}
            label={
              titleFallback
                ? t("settings.notion.textTitleFallback", {
                    name: property.name,
                  })
                : undefined
            }
            onChange={onChange}
            property={property}
            unselectedLabel={t("settings.notion.noInitialValue")}
          />
        ) : null}
      </Stack>
    </li>
  );
}

function TitleMapping({
  disabled,
  error,
  id,
  onChange,
  onSourceChange,
  property,
  source,
  value,
}: {
  disabled: boolean;
  error?: string;
  id: string;
  onChange: (value: string) => void;
  onSourceChange: NotionFormMappingsProps["onSourceChange"];
  property: NotionProperty;
  source: NotionFieldSource;
  value: string;
}): React.JSX.Element {
  return (
    <li className="notion-mapping-row">
      <Field label={`${property.name} *`}>{null}</Field>
      <Stack spacing="small">
        <FieldSourceSelect
          disabled={disabled}
          onChange={onSourceChange}
          property={property}
          source={source}
        />
        {source === "page-title" || source === "fixed" ? (
          <NotionTextField
            disabled={disabled}
            error={error}
            id={id}
            label={t(
              source === "fixed"
                ? "notionPane.title"
                : "settings.notion.titleFallback"
            )}
            onChange={onChange}
            value={value}
          />
        ) : null}
      </Stack>
    </li>
  );
}

export function NotionFormMappings({
  coverSource,
  disabled,
  errors,
  fieldSources,
  input,
  onChange,
  onCoverChange,
  onSourceChange,
  properties,
  urlColumn,
  urlPropertyId,
}: NotionFormMappingsProps): React.JSX.Element {
  const id = useId();
  const [showProperties, setShowProperties] = useState(false);
  const title = properties.find(({ type }) => type === "title");
  const sources = new Map(
    fieldSources.map(({ propertyId, source }) => [propertyId, source])
  );
  const titleSource = title
    ? (sources.get(title.id) ?? "page-title")
    : "page-title";
  const optional = properties.filter(
    (property) => property.type !== "title" && property.id !== urlPropertyId
  );
  const entries = new Map(
    input.values.map((entry) => [entry.propertyId, entry])
  );
  const active = optional.filter(
    (property) => sources.has(property.id) || entries.has(property.id)
  );
  const remaining = optional.filter((property) => !active.includes(property));

  const changeValue = useCallback(
    (entry: NotionPropertyValue) =>
      onChange({
        ...input,
        values: [
          ...input.values.filter(
            ({ propertyId }) => propertyId !== entry.propertyId
          ),
          entry,
        ],
      }),
    [input, onChange]
  );
  const changeTitle = useCallback(
    (value: string) => onChange({ ...input, title: value }),
    [input, onChange]
  );
  const changeUrl = useCallback(
    (url: string) => onChange({ ...input, url }),
    [input, onChange]
  );
  const changeCover = useCallback(
    (source: string | null) =>
      onCoverChange(source === "main-image" ? source : undefined),
    [onCoverChange]
  );
  const toggleProperties = useCallback(
    () => setShowProperties((open) => !open),
    []
  );
  const addProperty = useCallback(
    (property: NotionProperty) => {
      onSourceChange(property, "none");
      setShowProperties(false);
    },
    [onSourceChange]
  );

  return (
    <Fieldset
      legend={t("settings.notion.mappings")}
      legendVariant="editor"
      spacing="stack"
    >
      <ul className="notion-mapping-list">
        {title ? (
          <TitleMapping
            disabled={disabled}
            error={errors?.title}
            id={`${id}-title`}
            onChange={changeTitle}
            onSourceChange={onSourceChange}
            property={title}
            source={titleSource}
            value={input.title}
          />
        ) : null}
        <li className="notion-mapping-row">
          <Field label={`${t("notionPane.url")} *`}>
            <Hint>{t("notionPane.source.url")}</Hint>
          </Field>
          <Stack spacing="small">
            {urlColumn ?? <Hint>{t("notionPane.titleLink")}</Hint>}
            <NotionTextField
              disabled={disabled}
              error={errors?.url}
              id={`${id}-fallback-url`}
              label={t("settings.notion.urlFallback")}
              onChange={changeUrl}
              type="url"
              value={input.url}
            />
          </Stack>
        </li>
        <li className="notion-mapping-row">
          <Field label={t("notionPane.cover")}>{null}</Field>
          <Select
            ariaLabel={t("settings.notion.fieldSource", {
              name: t("notionPane.cover"),
            })}
            disabled={disabled}
            onValueChange={changeCover}
            options={[
              { label: t("notionPane.source.none"), value: "none" },
              { label: t("notionPane.source.main-image"), value: "main-image" },
            ]}
            value={coverSource ?? "none"}
            variant="pattern"
          />
        </li>
        {active.map((property) => (
          <OptionalMapping
            disabled={disabled}
            entry={entries.get(property.id)}
            error={errors?.properties.get(property.id)}
            key={property.id}
            onChange={changeValue}
            onSourceChange={onSourceChange}
            property={property}
            source={sources.get(property.id) ?? "fixed"}
          />
        ))}
      </ul>
      {remaining.length > 0 ? (
        <Stack spacing="small">
          <Button
            aria-controls={showProperties ? `${id}-fields` : undefined}
            aria-expanded={showProperties}
            className="notion-more-fields"
            disabled={disabled}
            onClick={toggleProperties}
            size="small"
            type="button"
            variant="ghost"
          >
            <Icon
              aria-hidden="true"
              name={showProperties ? "chevron-down" : "chevron-right"}
              size={14}
            />
            {t("settings.notion.addField")}
          </Button>
          {showProperties ? (
            <ButtonRow id={`${id}-fields`}>
              {remaining.map((property) => (
                <NotionAddPropertyButton
                  disabled={disabled}
                  key={property.id}
                  onAdd={addProperty}
                  property={property}
                />
              ))}
            </ButtonRow>
          ) : null}
        </Stack>
      ) : null}
    </Fieldset>
  );
}

function NotionAddPropertyButton({
  disabled,
  onAdd,
  property,
}: {
  disabled: boolean;
  onAdd: (property: NotionProperty) => void;
  property: NotionProperty;
}): React.JSX.Element {
  const add = useCallback(() => onAdd(property), [onAdd, property]);
  return (
    <Button
      className="notion-field-choice"
      disabled={disabled}
      onClick={add}
      size="small"
      type="button"
      variant="ghost"
    >
      {property.name}
    </Button>
  );
}
