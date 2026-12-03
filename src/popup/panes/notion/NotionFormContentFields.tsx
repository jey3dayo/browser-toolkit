import { useCallback, useId, useMemo } from "react";
import { Field } from "@/components/shared/Field";
import { Fieldset } from "@/components/shared/Fieldset";
import { Stack } from "@/components/shared/Layout";
import { Select } from "@/components/shared/Select";
import { SwitchField } from "@/components/shared/SwitchField";
import { Hint } from "@/components/shared/Typography";
import { t } from "@/i18n";
import { NotionFormContentBlocks } from "@/popup/panes/notion/NotionFormContentBlocks";
import type { FormBlockRow } from "@/popup/panes/notion/notionFormBlocks";
import {
  NOTION_IMAGE_SOURCES,
  type NotionClipAction,
  type NotionFormContent,
} from "@/schemas/notion";

export function NotionFormContentFields({
  blockErrors,
  blockRows,
  clipAction,
  content,
  disabled,
  onBlockRowsChange,
  onChange,
  sectionRef,
  submitAttempt,
  submitted,
}: {
  blockErrors: ReadonlyMap<string, string>;
  blockRows: FormBlockRow[];
  clipAction: NotionClipAction;
  content: NotionFormContent;
  disabled: boolean;
  onBlockRowsChange: (rows: FormBlockRow[]) => void;
  onChange: (content: NotionFormContent) => void;
  sectionRef: React.Ref<HTMLElement>;
  submitAttempt: number;
  submitted: boolean;
}): React.JSX.Element {
  const id = useId();
  const paused = clipAction === "bookmark";
  const { imageSource, pageContent } = content;
  const imageOptions = useMemo(
    () => [
      { label: t("settings.notion.contentImageNone"), value: "none" },
      ...NOTION_IMAGE_SOURCES.map((source) => ({
        label: t(`notionPane.source.${source}`),
        value: source,
      })),
    ],
    []
  );
  const changePageContent = useCallback(
    (checked: boolean) =>
      onChange({ pageContent: checked, ...(imageSource && { imageSource }) }),
    [imageSource, onChange]
  );
  const changeImage = useCallback(
    (value: string | null) => {
      const source = NOTION_IMAGE_SOURCES.find((entry) => entry === value);
      onChange({ pageContent, ...(source && { imageSource: source }) });
    },
    [onChange, pageContent]
  );
  return (
    <Fieldset
      className="notion-form-content"
      legend={t("settings.notion.content")}
      legendVariant="editor"
      ref={sectionRef}
      tabIndex={-1}
    >
      <Stack spacing="small">
        <SwitchField
          aria-describedby={paused ? `${id}-paused` : undefined}
          checked={pageContent}
          disabled={disabled || paused}
          id={`${id}-page-content`}
          label={t("settings.notion.pageContent")}
          onCheckedChange={changePageContent}
        />
        <Field
          htmlFor={`${id}-image`}
          label={t("settings.notion.contentImage")}
        >
          <Select
            ariaDescribedBy={paused ? `${id}-paused` : undefined}
            disabled={disabled || paused}
            onValueChange={changeImage}
            options={imageOptions}
            triggerId={`${id}-image`}
            value={imageSource ?? "none"}
            variant="pattern"
          />
        </Field>
        <NotionFormContentBlocks
          disabled={disabled || paused}
          editingPaused={paused}
          errors={submitted ? blockErrors : undefined}
          onChange={onBlockRowsChange}
          pageContent={pageContent}
          rows={blockRows}
          submitAttempt={submitAttempt}
        />
        {paused ? (
          <Hint id={`${id}-paused`}>{t("settings.notion.contentPaused")}</Hint>
        ) : null}
        {paused || pageContent || imageSource || blockRows.length > 0 ? null : (
          <Hint role="status">
            {t("settings.notion.contentSameAsBookmark")}
          </Hint>
        )}
      </Stack>
    </Fieldset>
  );
}
