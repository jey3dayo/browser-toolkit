import { useCallback, useId, useMemo } from "react";
import { Button } from "@/components/shared/Button";
import { Fieldset } from "@/components/shared/Fieldset";
import { ButtonRow } from "@/components/shared/Layout";
import { ProgressStatus } from "@/components/shared/ProgressStatus";
import { RadioFieldset } from "@/components/shared/RadioFieldset";
import { Select } from "@/components/shared/Select";
import { Switch } from "@/components/shared/Switch";
import { Hint } from "@/components/shared/Typography";
import { type TranslationKey, t } from "@/i18n";
import { NotionErrorNotice } from "@/popup/panes/notion/NotionErrorNotice";
import { NotionStaleNotice } from "@/popup/panes/notion/NotionStaleNotice";
import type { readFormEditorInput } from "@/popup/panes/notion/notionFormAssignments";
import { clipActionLabel } from "@/popup/panes/notion/notionFormContentSettings";
import { earliestFetchTime } from "@/popup/panes/notion/useNotionDestinations";
import type { SchemaLookup } from "@/popup/panes/notion/useNotionFormSchema";
import {
  NOTION_CLIP_ACTIONS,
  type NotionClipAction,
  type NotionDatabaseOption,
  type NotionError,
  type NotionStale,
} from "@/schemas/notion";
import { canRetryNotionError } from "@/utils/notion_rate_limit";

function detectionHintKey(
  hasUrlColumn: boolean,
  turnsOnWithUrlColumn: boolean
): TranslationKey {
  if (hasUrlColumn) {
    return "settings.notion.detectionHint";
  }
  return turnsOnWithUrlColumn
    ? "settings.notion.detectionTurnsOnWithUrlColumn"
    : "settings.notion.detectionNeedsUrlColumn";
}

export function NotionFormSettings({
  children,
  detectExistingPages,
  disabled,
  hasUrlColumn,
  newForm,
  onDetectChange,
  showOptions,
}: {
  children: React.ReactNode;
  detectExistingPages: boolean;
  disabled: boolean;
  hasUrlColumn: boolean;
  newForm: boolean;
  onDetectChange: (enabled: boolean) => void;
  showOptions: boolean;
}): React.JSX.Element {
  const id = useId();
  const detectionId = `${id}-detection`;
  return (
    <Fieldset
      legend={t("settings.notion.formSettings")}
      legendVariant="editor"
      spacing="stack"
    >
      <div className="notion-setting-list">
        {children}
        {showOptions ? (
          <div className="notion-setting-row">
            <label className="notion-setting-label" htmlFor={detectionId}>
              {t("settings.notion.detectExistingPages")}
            </label>
            <div className="notion-setting-control">
              <div className="notion-setting-line notion-setting-line--top">
                <span className="notion-setting-switch">
                  <Switch
                    aria-describedby={`${detectionId}-hint`}
                    checked={hasUrlColumn && detectExistingPages}
                    disabled={disabled || !hasUrlColumn}
                    id={detectionId}
                    onCheckedChange={onDetectChange}
                  />
                </span>
                <Hint
                  className="notion-setting-note"
                  id={`${detectionId}-hint`}
                >
                  {t(
                    detectionHintKey(
                      hasUrlColumn,
                      newForm && detectExistingPages
                    )
                  )}
                </Hint>
              </div>
            </div>
          </div>
        ) : null}
      </div>
      {newForm && showOptions && !disabled ? (
        <Hint>{t("settings.notion.completeNewForm")}</Hint>
      ) : null}
    </Fieldset>
  );
}

export function NotionClipActionField({
  clipAction,
  disabled,
  onChange,
}: {
  clipAction: NotionClipAction;
  disabled: boolean;
  onChange: (action: NotionClipAction) => void;
}): React.JSX.Element {
  const labelId = `${useId()}-clip-action`;
  const groups = useMemo(
    () => [
      {
        options: NOTION_CLIP_ACTIONS.map((value) => ({
          label: clipActionLabel(value),
          value,
        })),
      },
    ],
    []
  );
  const change = useCallback(
    (value: string) => {
      const next = NOTION_CLIP_ACTIONS.find((action) => action === value);
      if (next) {
        onChange(next);
      }
    },
    [onChange]
  );
  return (
    <div className="notion-setting-list">
      <div className="notion-setting-row">
        <span className="notion-setting-label" id={labelId}>
          {t("settings.notion.clipAction")}
        </span>
        <div className="notion-setting-control">
          <div className="notion-setting-line">
            <RadioFieldset
              disabled={disabled}
              groups={groups}
              labelledBy={labelId}
              name="clipAction"
              onValueChange={change}
              value={clipAction}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

export function NotionFormSaveNotice({
  error,
}: {
  error: NotionError;
}): React.JSX.Element {
  if (error.kind === "storage") {
    return (
      <p className="notion-error-message" role="alert">
        {t("settings.notion.saveFormFailed")}
      </p>
    );
  }
  return <NotionErrorNotice error={error} />;
}

function staleInformation(
  schema: SchemaLookup,
  destination: NotionDatabaseOption | null
): NotionStale | undefined {
  const staleSchema =
    schema.status === "ready" ? schema.value.stale : undefined;
  const fetchedAt = earliestFetchTime([
    staleSchema?.fetchedAt,
    destination?.fetchedAt,
  ]);
  return fetchedAt ? { error: staleSchema?.error, fetchedAt } : undefined;
}

export function NotionSchemaFeedback({
  destination,
  onRetry,
  schema,
}: {
  destination: NotionDatabaseOption | null;
  onRetry: () => void;
  schema: SchemaLookup;
}): React.JSX.Element {
  const stale = staleInformation(schema, destination);
  return (
    <>
      {schema.status === "loading" ? (
        <ProgressStatus label={t("notionPane.loading")} standalone />
      ) : null}
      {schema.status === "error" ? (
        <>
          <NotionErrorNotice error={schema.error} />
          {canRetryNotionError(schema.error) ? (
            <ButtonRow>
              <Button onClick={onRetry} type="button" variant="outline">
                {t("notionPane.retry")}
              </Button>
            </ButtonRow>
          ) : null}
        </>
      ) : null}
      {stale ? <NotionStaleNotice onRefresh={onRetry} stale={stale} /> : null}
    </>
  );
}

type UrlSelector = NonNullable<
  ReturnType<typeof readFormEditorInput>["urlSelector"]
>;

export function urlColumnControls({
  disabled,
  onChange,
  reviewId,
  selector,
}: {
  disabled: boolean;
  onChange: (value: string | null) => void;
  reviewId: string;
  selector: UrlSelector | null | undefined;
}): { notice: React.ReactNode; select: React.ReactNode } {
  if (!selector) {
    return { notice: null, select: null };
  }
  return {
    notice: selector.lostUrlColumn ? (
      <Hint id={reviewId} role="status">
        {t("settings.notion.reviewUrlProperty")}
      </Hint>
    ) : null,
    select: (
      <NotionUrlColumnSelect
        disabled={disabled}
        onChange={onChange}
        reviewId={reviewId}
        selector={selector}
      />
    ),
  };
}

function NotionUrlColumnSelect({
  disabled,
  onChange,
  reviewId,
  selector,
}: {
  disabled: boolean;
  onChange: (value: string | null) => void;
  reviewId: string;
  selector: UrlSelector;
}): React.JSX.Element {
  const { columns, lostUrlColumn, value } = selector;
  return (
    <Select
      ariaDescribedBy={lostUrlColumn ? reviewId : undefined}
      ariaInvalid={lostUrlColumn || undefined}
      ariaLabel={t("settings.notion.urlProperty")}
      className="notion-select-trigger notion-row-select"
      disabled={disabled}
      onValueChange={onChange}
      options={[
        ...(value === null
          ? [
              {
                disabled: true,
                label: t("settings.notion.chooseUrlProperty"),
                value: null,
              },
            ]
          : []),
        ...columns.map(({ name, id: propertyId }) => ({
          label: name,
          value: propertyId,
        })),
        { label: t("settings.notion.titleLinkDestination"), value: "" },
      ]}
      popupWidth="content"
      value={value}
      variant="pattern"
    />
  );
}
