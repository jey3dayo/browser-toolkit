import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/shared/Button";
import { Stack } from "@/components/shared/Layout";
import {
  Select,
  type SelectOption,
  type SelectOptionGroup,
} from "@/components/shared/Select";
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

type PageSource = Exclude<NotionFieldSource, "fixed" | "none">;

const isPageSource = (source: NotionFieldSource): source is PageSource =>
  source !== "fixed" && source !== "none";

function valueSourceOptions(
  pageSources: readonly PageSource[],
  rest: readonly ("fixed" | "none")[]
): (SelectOption | SelectOptionGroup)[] {
  const pageOptions = pageSources.map((value) => ({
    label: t(`notionPane.source.${value}`),
    value,
  }));
  return [
    ...(pageOptions.length > 0
      ? [{ label: t("settings.notion.valueSource.page"), options: pageOptions }]
      : []),
    ...rest.map((value) => ({
      label: t(`settings.notion.valueSource.${value}`),
      value,
    })),
  ];
}

export function FieldSourceSelect({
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
  const sources = notionFieldSources(property.type);
  const choose = useCallback(
    (value: string | null) => {
      const selected = sources.find((option) => option === value);
      if (selected) {
        onChange(property, selected);
      }
    },
    [onChange, property, sources]
  );
  return (
    <Select
      ariaLabel={t("settings.notion.fieldSource", { name: property.name })}
      className="notion-row-select"
      disabled={disabled}
      onValueChange={choose}
      options={valueSourceOptions(
        sources.filter(isPageSource),
        sources.filter(
          (candidate): candidate is "fixed" | "none" =>
            candidate === "fixed" || candidate === "none"
        )
      )}
      popupWidth="content"
      value={source}
      variant="pattern"
    />
  );
}

function OptionalFallback({
  children,
  disabled,
  failed,
  filled,
}: {
  children: React.ReactNode;
  disabled: boolean;
  failed: boolean;
  filled: boolean;
}): React.JSX.Element {
  const [latched, setLatched] = useState(false);
  const [focusRequested, setFocusRequested] = useState(false);
  const region = useRef<HTMLDivElement>(null);
  const shown = latched || filled || failed;
  if (shown && !latched) {
    setLatched(true);
  }
  useEffect(() => {
    if (focusRequested) {
      region.current?.querySelector<HTMLElement>("input, textarea")?.focus();
      setFocusRequested(false);
    }
  }, [focusRequested]);
  const reveal = useCallback(() => {
    setLatched(true);
    setFocusRequested(true);
  }, []);
  if (!shown) {
    return (
      <div>
        <Button
          disabled={disabled}
          onClick={reveal}
          size="small"
          type="button"
          variant="outline"
        >
          {t("settings.notion.setFallback")}
        </Button>
      </div>
    );
  }
  return <div ref={region}>{children}</div>;
}

export function FieldPanel({
  disabled,
  entry,
  error,
  onChange,
  onCreateOption,
  property,
  source,
}: {
  disabled: boolean;
  entry?: NotionPropertyValue;
  error?: string;
  onChange: (value: NotionPropertyValue) => void;
  onCreateOption: AdditionalFieldProps["onCreateOption"];
  property: NotionProperty;
  source: NotionFieldSource;
}): React.JSX.Element | null {
  if (source === "fixed") {
    return (
      <AdditionalNotionField
        disabled={disabled}
        entry={entry}
        error={error}
        onChange={onChange}
        onCreateOption={onCreateOption}
        property={property}
        unselectedLabel={t("settings.notion.noInitialValue")}
      />
    );
  }
  if (property.type === "rich_text" && source === "page-title") {
    return (
      <OptionalFallback
        disabled={disabled}
        failed={Boolean(error)}
        filled={typeof entry?.value === "string" && entry.value !== ""}
      >
        <AdditionalNotionField
          disabled={disabled}
          entry={entry}
          error={error}
          label={t("settings.notion.textTitleFallback", {
            name: property.name,
          })}
          onChange={onChange}
          onCreateOption={onCreateOption}
          property={property}
        />
      </OptionalFallback>
    );
  }
  return null;
}

export function TitlePanel({
  disabled,
  error,
  id,
  onChange,
  source,
  value,
}: {
  disabled: boolean;
  error?: string;
  id: string;
  onChange: (value: string) => void;
  source: NotionFieldSource;
  value: string;
}): React.JSX.Element | null {
  if (source === "fixed") {
    return (
      <NotionTextField
        disabled={disabled}
        error={error}
        id={id}
        label={t("notionPane.title")}
        onChange={onChange}
        value={value}
      />
    );
  }
  if (source === "page-title") {
    return (
      <OptionalFallback
        disabled={disabled}
        failed={Boolean(error)}
        filled={value !== ""}
      >
        <NotionTextField
          disabled={disabled}
          error={error}
          id={id}
          label={t("settings.notion.titleFallback")}
          onChange={onChange}
          value={value}
        />
      </OptionalFallback>
    );
  }
  return null;
}

export function UrlPanel({
  disabled,
  error,
  id,
  notice,
  onChange,
  value,
}: {
  disabled: boolean;
  error?: string;
  id: string;
  notice: React.ReactNode;
  onChange: (value: string) => void;
  value: string;
}): React.JSX.Element {
  return (
    <Stack spacing="small">
      {notice}
      <OptionalFallback
        disabled={disabled}
        failed={Boolean(error)}
        filled={value !== ""}
      >
        <NotionTextField
          disabled={disabled}
          error={error}
          id={id}
          label={t("settings.notion.urlFallback")}
          onChange={onChange}
          type="url"
          value={value}
        />
      </OptionalFallback>
    </Stack>
  );
}

export function CoverSourceSelect({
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
      className="notion-row-select"
      disabled={disabled}
      onValueChange={choose}
      options={valueSourceOptions(NOTION_IMAGE_SOURCES, ["none"])}
      popupWidth="content"
      value={coverSource ?? "none"}
      variant="pattern"
    />
  );
}
