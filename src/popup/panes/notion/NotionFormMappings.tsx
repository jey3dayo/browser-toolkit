import { useCallback, useId, useState } from "react";
import { Button } from "@/components/shared/Button";
import { Field } from "@/components/shared/Field";
import { Fieldset } from "@/components/shared/Fieldset";
import { ButtonRow, Stack } from "@/components/shared/Layout";
import { Hint } from "@/components/shared/Typography";
import { t } from "@/i18n";
import {
  AdditionalNotionField,
  NotionTextField,
} from "@/popup/panes/notion/NotionPropertyFields";
import type { NotionPropertyErrors } from "@/popup/panes/notion/notionPropertyValues";
import type {
  NotionCreatePageInput,
  NotionProperty,
  NotionPropertyValue,
} from "@/schemas/notion";

type NotionFormMappingsProps = {
  disabled: boolean;
  errors?: NotionPropertyErrors;
  input: NotionCreatePageInput;
  onChange: (input: NotionCreatePageInput) => void;
  properties: NotionProperty[];
  urlColumn: React.ReactNode;
  urlPropertyId?: string;
};

function hasDefault(entry: NotionPropertyValue | undefined): boolean {
  return Boolean(
    entry &&
      entry.value !== "" &&
      (!Array.isArray(entry.value) || entry.value.length > 0)
  );
}

function OptionalMapping({
  disabled,
  entry,
  error,
  onChange,
  onRemove,
  property,
}: {
  disabled: boolean;
  entry?: NotionPropertyValue;
  error?: string;
  onChange: (value: NotionPropertyValue) => void;
  onRemove: (propertyId: string) => void;
  property: NotionProperty;
}): React.JSX.Element {
  const setOff = useCallback(
    () => onChange({ propertyId: property.id, type: "checkbox", value: false }),
    [onChange, property.id]
  );
  const remove = useCallback(
    () => onRemove(property.id),
    [onRemove, property.id]
  );
  return (
    <li className="notion-mapping-row">
      {property.type === "checkbox" && !entry ? (
        <Field label={property.name}>{null}</Field>
      ) : (
        <AdditionalNotionField
          disabled={disabled}
          entry={entry}
          error={error}
          onChange={onChange}
          property={property}
          unselectedLabel={t("settings.notion.noInitialValue")}
        />
      )}
      <ButtonRow className="notion-mapping-actions">
        {hasDefault(entry) ? (
          <Button
            aria-label={t("settings.notion.removeDefault", {
              name: property.name,
            })}
            disabled={disabled}
            onClick={remove}
            size="small"
            type="button"
            variant="ghost"
          >
            {t("settings.notion.removeDefaultButton")}
          </Button>
        ) : (
          <Hint>{t("settings.notion.noInitialValue")}</Hint>
        )}
        {property.type === "checkbox" && !entry ? (
          <Button
            disabled={disabled}
            onClick={setOff}
            size="small"
            type="button"
            variant="ghost"
          >
            {t("settings.notion.fixedValue")}
          </Button>
        ) : null}
      </ButtonRow>
    </li>
  );
}

export function NotionFormMappings({
  disabled,
  errors,
  input,
  onChange,
  properties,
  urlColumn,
  urlPropertyId,
}: NotionFormMappingsProps): React.JSX.Element {
  const id = useId();
  const [added, setAdded] = useState<string[]>([]);
  const [showProperties, setShowProperties] = useState(false);
  const title = properties.find(({ type }) => type === "title");
  const optional = properties.filter(
    (property) => property.type !== "title" && property.id !== urlPropertyId
  );
  const entries = new Map(
    input.values.map((entry) => [entry.propertyId, entry])
  );
  const active = optional.filter(
    (property) =>
      hasDefault(entries.get(property.id)) || added.includes(property.id)
  );
  const remaining = optional.filter((property) => !active.includes(property));

  const changeValue = useCallback(
    (entry: NotionPropertyValue) => {
      setAdded((current) =>
        current.includes(entry.propertyId)
          ? current
          : [...current, entry.propertyId]
      );
      const values = new Map(
        input.values.map((value) => [value.propertyId, value])
      );
      values.set(entry.propertyId, entry);
      onChange({ ...input, values: [...values.values()] });
    },
    [input, onChange]
  );

  const removeProperty = useCallback(
    (propertyId: string) => {
      setAdded((current) =>
        current.filter((addedId) => addedId !== propertyId)
      );
      onChange({
        ...input,
        values: input.values.filter((entry) => entry.propertyId !== propertyId),
      });
    },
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
  const toggleProperties = useCallback(
    () => setShowProperties((open) => !open),
    []
  );
  const addProperty = useCallback((propertyId: string) => {
    setAdded((current) => [...current, propertyId]);
    setShowProperties(false);
  }, []);

  return (
    <Fieldset legend={t("settings.notion.mappings")} spacing="stack">
      <ul className="notion-mapping-list">
        <li className="notion-mapping-row">
          <Field label={`${title?.name} *`}>
            <Hint>{t("settings.notion.pageTitle")}</Hint>
          </Field>
          <NotionTextField
            disabled={disabled}
            error={errors?.title}
            id={`${id}-title`}
            label={t("settings.notion.titleFallback")}
            onChange={changeTitle}
            value={input.title}
          />
        </li>
        <li className="notion-mapping-row">
          <Field label={`${t("notionPane.url")} *`}>
            <Hint>{t("settings.notion.pageUrl")}</Hint>
            {urlColumn ?? <Hint>{t("notionPane.titleLink")}</Hint>}
          </Field>
          <NotionTextField
            disabled={disabled}
            error={errors?.url}
            id={`${id}-fallback-url`}
            label={t("settings.notion.urlFallback")}
            onChange={changeUrl}
            type="url"
            value={input.url}
          />
        </li>
        {active.map((property) => (
          <OptionalMapping
            disabled={disabled}
            entry={entries.get(property.id)}
            error={errors?.properties.get(property.id)}
            key={property.id}
            onChange={changeValue}
            onRemove={removeProperty}
            property={property}
          />
        ))}
      </ul>
      {remaining.length > 0 ? (
        <Stack spacing="small">
          <Button
            aria-controls={showProperties ? `${id}-fields` : undefined}
            aria-expanded={showProperties}
            disabled={disabled}
            onClick={toggleProperties}
            type="button"
            variant="ghost"
          >
            {showProperties
              ? t("settings.notion.moreProperties", { count: remaining.length })
              : t("settings.notion.addField")}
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
  onAdd: (id: string) => void;
  property: NotionProperty;
}): React.JSX.Element {
  const add = useCallback(() => onAdd(property.id), [onAdd, property.id]);
  return (
    <Button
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
