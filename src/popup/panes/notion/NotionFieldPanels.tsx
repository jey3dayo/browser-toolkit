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
import { isChoiceProperty } from "@/popup/panes/notion/notionFieldSummary";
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

type OwnSource = "fixed" | "none" | "at-save";
type PageSource = Exclude<NotionFieldSource, OwnSource>;

const isOwnSource = (source: NotionFieldSource): source is OwnSource =>
  source === "fixed" || source === "none" || source === "at-save";
const isPageSource = (source: NotionFieldSource): source is PageSource =>
  !isOwnSource(source);

function valueSourceOptions(
  pageSources: readonly PageSource[],
  rest: readonly OwnSource[],
  unavailable: readonly OwnSource[] = [],
  choice = false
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
      ...(unavailable.includes(value) && {
        description: t("settings.notion.valueSource.atSaveUnavailable"),
        disabled: true,
      }),
      label:
        choice && value === "none"
          ? t("notionPane.noSelection")
          : t(`settings.notion.valueSource.${value}`),
      value,
    })),
  ];
}

export function FieldSourceSelect({
  disabled,
  hidden = false,
  onChange,
  property,
  source,
}: {
  disabled: boolean;
  hidden?: boolean;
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
        sources.filter(isOwnSource),
        hidden ? ["at-save"] : [],
        isChoiceProperty(property)
      )}
      popupWidth="content"
      value={source}
      variant="pattern"
    />
  );
}

type FallbackLatch = { reveal: () => void; shown: boolean };

function useFallbackLatch(
  applies: boolean,
  filled: boolean,
  failed: boolean
): FallbackLatch {
  const [latched, setLatched] = useState(false);
  const shown = applies && (latched || filled || failed);
  if (shown && !latched) {
    setLatched(true);
  }
  const reveal = useCallback(() => setLatched(true), []);
  return { reveal, shown };
}

function OptionalFallback({
  children,
  disabled,
  latch,
}: {
  children: React.ReactNode;
  disabled: boolean;
  latch: FallbackLatch;
}): React.JSX.Element {
  const [focusRequested, setFocusRequested] = useState(false);
  const region = useRef<HTMLDivElement>(null);
  const { reveal: latchReveal, shown } = latch;
  useEffect(() => {
    if (focusRequested) {
      region.current?.querySelector<HTMLElement>("input, textarea")?.focus();
      setFocusRequested(false);
    }
  }, [focusRequested]);
  const reveal = useCallback(() => {
    latchReveal();
    setFocusRequested(true);
  }, [latchReveal]);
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
  const hasFallback = property.type === "rich_text" && source === "page-title";
  const latch = useFallbackLatch(
    hasFallback,
    typeof entry?.value === "string" && entry.value !== "",
    Boolean(error)
  );
  if (source === "fixed") {
    return (
      <AdditionalNotionField
        disabled={disabled}
        entry={entry}
        error={error}
        labelHidden
        onChange={onChange}
        onCreateOption={onCreateOption}
        property={property}
      />
    );
  }
  if (hasFallback) {
    return (
      <OptionalFallback disabled={disabled} latch={latch}>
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
  const latch = useFallbackLatch(
    source === "page-title",
    value !== "",
    Boolean(error)
  );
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
      <OptionalFallback disabled={disabled} latch={latch}>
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
  const latch = useFallbackLatch(true, value !== "", Boolean(error));
  return (
    <Stack spacing="small">
      {notice}
      <OptionalFallback disabled={disabled} latch={latch}>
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
