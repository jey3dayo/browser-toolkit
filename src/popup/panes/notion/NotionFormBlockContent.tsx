import { type ChangeEvent, useCallback, useMemo } from "react";
import { Field } from "@/components/shared/Field";
import { Stack } from "@/components/shared/Layout";
import { Select } from "@/components/shared/Select";
import { Textarea } from "@/components/shared/Textarea";
import { Hint } from "@/components/shared/Typography";
import { t } from "@/i18n";
import { NotionTextField } from "@/popup/panes/notion/NotionPropertyInputs";
import {
  FORM_BLOCK_IMAGE_SOURCES,
  FORM_BLOCK_LINK_SOURCES,
  type FormBlockSource,
} from "@/popup/panes/notion/notionFormBlocks";
import { NOTION_TEXT_LIMIT, type NotionFormBlock } from "@/schemas/notion";

function SourcePanel<Source extends FormBlockSource>({
  disabled,
  error,
  id,
  label,
  onSourceChange,
  onUrlChange,
  source,
  sources,
  url,
}: {
  disabled: boolean;
  error?: string;
  id: string;
  label: string;
  onSourceChange: (source: Source) => void;
  onUrlChange: (url: string) => void;
  source: Source;
  sources: readonly Source[];
  url?: string;
}): React.JSX.Element {
  const options = useMemo(
    () =>
      sources.map((value) => ({
        label: t(`notionPane.source.${value}`),
        value,
      })),
    [sources]
  );
  const choose = useCallback(
    (value: string | null) => {
      const next = sources.find((candidate) => candidate === value);
      if (next) {
        onSourceChange(next);
      }
    },
    [onSourceChange, sources]
  );
  return (
    <Stack spacing="small">
      <Select
        ariaLabel={t("settings.notion.fieldSource", { name: label })}
        disabled={disabled}
        onValueChange={choose}
        options={options}
        value={source}
        variant="pattern"
      />
      {url === undefined ? null : (
        <NotionTextField
          disabled={disabled}
          error={error}
          id={id}
          label={t("settings.notion.blockUrl")}
          onChange={onUrlChange}
          type="url"
          value={url}
        />
      )}
    </Stack>
  );
}

export function BlockContentPanel({
  block,
  disabled,
  error,
  id,
  label,
  onChange,
}: {
  block: NotionFormBlock;
  disabled: boolean;
  error?: string;
  id: string;
  label: string;
  onChange: (block: NotionFormBlock) => void;
}): React.JSX.Element | null {
  const { position } = block;
  const changeText = useCallback(
    (event: ChangeEvent<HTMLTextAreaElement>) =>
      onChange({
        position,
        text: event.currentTarget.value,
        type: "paragraph",
      }),
    [onChange, position]
  );
  const changeImageSource = useCallback(
    (source: (typeof FORM_BLOCK_IMAGE_SOURCES)[number]) =>
      onChange(
        source === "fixed"
          ? { position, source, type: "image", url: "" }
          : { position, source, type: "image" }
      ),
    [onChange, position]
  );
  const changeImageUrl = useCallback(
    (url: string) =>
      onChange({ position, source: "fixed", type: "image", url }),
    [onChange, position]
  );
  const changeLinkSource = useCallback(
    (source: (typeof FORM_BLOCK_LINK_SOURCES)[number]) =>
      onChange(
        source === "fixed"
          ? { position, source, type: "bookmark", url: "" }
          : { position, source, type: "bookmark" }
      ),
    [onChange, position]
  );
  const changeLinkUrl = useCallback(
    (url: string) =>
      onChange({ position, source: "fixed", type: "bookmark", url }),
    [onChange, position]
  );
  switch (block.type) {
    case "paragraph":
      return (
        <Field htmlFor={id} label={t("settings.notion.blockText")}>
          <Textarea
            aria-describedby={error ? `${id}-error` : undefined}
            aria-invalid={error ? true : undefined}
            disabled={disabled}
            id={id}
            maxLength={NOTION_TEXT_LIMIT}
            onChange={changeText}
            rows={3}
            value={block.text}
            variant="pattern"
          />
          {error ? (
            <Hint className="hint--danger" id={`${id}-error`} role="alert">
              {error}
            </Hint>
          ) : null}
        </Field>
      );
    case "image":
      return (
        <SourcePanel
          disabled={disabled}
          error={error}
          id={id}
          label={label}
          onSourceChange={changeImageSource}
          onUrlChange={changeImageUrl}
          source={block.source}
          sources={FORM_BLOCK_IMAGE_SOURCES}
          url={block.source === "fixed" ? block.url : undefined}
        />
      );
    case "bookmark":
      return (
        <SourcePanel
          disabled={disabled}
          error={error}
          id={id}
          label={label}
          onSourceChange={changeLinkSource}
          onUrlChange={changeLinkUrl}
          source={block.source}
          sources={FORM_BLOCK_LINK_SOURCES}
          url={block.source === "fixed" ? block.url : undefined}
        />
      );
    default:
      return null;
  }
}
