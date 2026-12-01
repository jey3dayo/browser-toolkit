import { useCallback } from "react";
import { Stack } from "@/components/shared/Layout";
import { Select } from "@/components/shared/Select";
import { Hint } from "@/components/shared/Typography";
import { t } from "@/i18n";
import {
  type AdditionalFieldProps,
  AdditionalNotionField,
  NotionTextField,
} from "@/popup/panes/notion/NotionPropertyInputs";
import {
  NOTION_IMAGE_SOURCES,
  type NotionFieldSource,
  type NotionForm,
  type NotionProperty,
  type NotionPropertyValue,
  notionFieldSources,
} from "@/schemas/notion";

export type SourceChange = (
  property: NotionProperty,
  source: NotionFieldSource | undefined
) => void;

function FieldSourceSelect({
  disabled,
  onChange,
  property,
  source,
}: {
  disabled: boolean;
  onChange: SourceChange;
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

export function FieldPanel({
  disabled,
  entry,
  error,
  onChange,
  onCreateOption,
  onSourceChange,
  property,
  source,
}: {
  disabled: boolean;
  entry?: NotionPropertyValue;
  error?: string;
  onChange: (value: NotionPropertyValue) => void;
  onCreateOption: AdditionalFieldProps["onCreateOption"];
  onSourceChange: SourceChange;
  property: NotionProperty;
  source: NotionFieldSource;
}): React.JSX.Element {
  const titleFallback =
    property.type === "rich_text" && source === "page-title";
  return (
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
              ? t("settings.notion.textTitleFallback", { name: property.name })
              : undefined
          }
          onChange={onChange}
          onCreateOption={onCreateOption}
          property={property}
          unselectedLabel={t("settings.notion.noInitialValue")}
        />
      ) : null}
    </Stack>
  );
}

export function TitlePanel({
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
  onSourceChange: SourceChange;
  property: NotionProperty;
  source: NotionFieldSource;
  value: string;
}): React.JSX.Element {
  return (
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
  );
}

export function UrlPanel({
  disabled,
  error,
  id,
  onChange,
  urlColumn,
  value,
}: {
  disabled: boolean;
  error?: string;
  id: string;
  onChange: (value: string) => void;
  urlColumn: React.ReactNode;
  value: string;
}): React.JSX.Element {
  return (
    <Stack spacing="small">
      {urlColumn ?? <Hint>{t("notionPane.titleLink")}</Hint>}
      <NotionTextField
        disabled={disabled}
        error={error}
        id={id}
        label={t("settings.notion.urlFallback")}
        onChange={onChange}
        type="url"
        value={value}
      />
    </Stack>
  );
}

export function CoverPanel({
  coverSource,
  disabled,
  onChange,
}: {
  coverSource: NotionForm["coverSource"];
  disabled: boolean;
  onChange: (source: NotionForm["coverSource"]) => void;
}): React.JSX.Element {
  const choose = useCallback(
    (value: string | null) =>
      onChange(NOTION_IMAGE_SOURCES.find((source) => source === value)),
    [onChange]
  );
  return (
    <Select
      ariaLabel={t("settings.notion.fieldSource", {
        name: t("notionPane.cover"),
      })}
      disabled={disabled}
      onValueChange={choose}
      options={[
        { label: t("notionPane.source.none"), value: "none" },
        ...NOTION_IMAGE_SOURCES.map((source) => ({
          label: t(`notionPane.source.${source}`),
          value: source,
        })),
      ]}
      value={coverSource ?? "none"}
      variant="pattern"
    />
  );
}
