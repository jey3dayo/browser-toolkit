import { useId } from "react";
import { Button } from "@/components/shared/Button";
import { Field } from "@/components/shared/Field";
import { Fieldset } from "@/components/shared/Fieldset";
import { Form } from "@/components/shared/Form";
import { ButtonRow, Stack } from "@/components/shared/Layout";
import { ProgressStatus } from "@/components/shared/ProgressStatus";
import { Select } from "@/components/shared/Select";
import { SwitchField } from "@/components/shared/SwitchField";
import { Hint, PaneSubtitle } from "@/components/shared/Typography";
import { t } from "@/i18n";
import { NotionDestinationPicker } from "@/popup/panes/notion/NotionDestinationPicker";
import { NotionErrorNotice } from "@/popup/panes/notion/NotionErrorNotice";
import { NotionFormMappings } from "@/popup/panes/notion/NotionFormMappings";
import type { readFormEditorInput } from "@/popup/panes/notion/notionFormAssignments";

import {
  type NotionFormEditorProps,
  useNotionFormEditor,
} from "@/popup/panes/notion/useNotionFormEditor";
import type { SchemaLookup } from "@/popup/panes/notion/useNotionFormSchema";
import type { NotionError, NotionFormInput } from "@/schemas/notion";

export function NotionFormEditor(
  props: NotionFormEditorProps
): React.JSX.Element {
  const { form, onCancel, onReload, runtime, savedToken } = props;
  const {
    addField,
    changeDestination,
    changeFieldFlag,
    changeFieldSource,
    changeUrlColumn,
    clipAction,
    coverSource,
    createOption,
    currentFieldSources,
    currentDestination,
    detectExistingPages,
    errors,
    fieldRows,
    fieldSettings,
    formUnavailable,
    headingId,
    headingRef,
    id,
    input,
    lostDefaults,
    needsUrlColumn,
    reloadError,
    pending,
    properties,
    refresh,
    removeField,
    reorderFields,
    replaceField,
    resolving,
    saveError,
    schema,
    selection,
    setCoverSource,
    setDetectExistingPages,
    setInputDraft,
    submit,
    submitAttempt,
    submitted,
    unassignedProperties,
    urlPropertyId,
    urlSelector,
  } = useNotionFormEditor(props);

  return (
    <Form
      aria-labelledby={headingId}
      className="notion-editor-inputs notion-form-editor"
      noValidate
      onFormSubmit={submit}
      variant="stack"
    >
      <PaneSubtitle id={headingId} ref={headingRef} tabIndex={-1}>
        {t(form ? "settings.notion.editorEdit" : "settings.notion.newForm")}
      </PaneSubtitle>
      {reloadError ? (
        <Stack spacing="small">
          <NotionErrorNotice error={reloadError} />
          <ButtonRow>
            <Button onClick={onReload} type="button" variant="outline">
              {t("notionPane.reloadForm")}
            </Button>
          </ButtonRow>
        </Stack>
      ) : null}
      <NotionDestinationPicker
        current={currentDestination}
        disabled={pending}
        onChoose={changeDestination}
        onRefreshCurrent={refresh}
        runtime={runtime}
        savedToken={savedToken}
      />
      {selection &&
      !resolving &&
      !currentDestination?.label &&
      schema.status !== "error" ? (
        <Stack spacing="small">
          <Hint role="status">{t("settings.notion.repairDestination")}</Hint>
          <ButtonRow>
            <Button onClick={refresh} type="button" variant="outline">
              {t("settings.notion.refresh")}
            </Button>
          </ButtonRow>
        </Stack>
      ) : null}
      {selection ? (
        <NotionSchemaFeedback onRetry={refresh} schema={schema} />
      ) : null}
      {selection ? (
        <NotionFormSettings
          clipAction={clipAction}
          detectExistingPages={detectExistingPages}
          disabled={pending || schema.status !== "ready"}
          hasUrlColumn={Boolean(urlPropertyId)}
          onDetectChange={setDetectExistingPages}
        />
      ) : null}
      {lostDefaults.length > 0 ? (
        <Hint role="status">
          {t("settings.notion.reviewDefaults")} {lostDefaults.join("、")}
        </Hint>
      ) : null}
      {properties.length > 0 ? (
        <NotionFormMappings
          coverSource={coverSource}
          disabled={pending || schema.status !== "ready"}
          errors={submitted ? errors : undefined}
          fieldRows={fieldRows}
          fieldSettings={fieldSettings}
          fieldSources={currentFieldSources}
          input={input}
          key={selection?.dataSourceId}
          needsUrlColumn={needsUrlColumn}
          onChange={setInputDraft}
          onCoverChange={setCoverSource}
          onCreateOption={createOption}
          onFieldAdd={addField}
          onFieldFlagChange={changeFieldFlag}
          onFieldRemove={removeField}
          onFieldReplace={replaceField}
          onFieldsReorder={reorderFields}
          onSourceChange={changeFieldSource}
          properties={properties}
          submitAttempt={submitAttempt}
          unassigned={unassignedProperties}
          urlPropertyId={urlPropertyId}
          urlColumn={
            urlSelector ? (
              <NotionUrlColumnField
                disabled={pending}
                id={`${id}-url-property`}
                onChange={changeUrlColumn}
                selector={urlSelector}
              />
            ) : null
          }
        />
      ) : null}
      {selection ? (
        <Fieldset legend={t("settings.notion.content")} legendVariant="editor">
          <Hint>{t("settings.notion.contentPaused")}</Hint>
        </Fieldset>
      ) : null}
      {saveError && !reloadError ? (
        <NotionFormSaveNotice error={saveError} />
      ) : null}
      <ButtonRow className="notion-form-footer">
        <Button
          disabled={pending}
          onClick={onCancel}
          type="button"
          variant="outline"
        >
          {t("settings.notion.cancel")}
        </Button>
        {selection ? (
          <Button
            disabled={pending || formUnavailable}
            type="submit"
            variant="primary"
          >
            {t("settings.notion.saveForm")}
          </Button>
        ) : null}
      </ButtonRow>
    </Form>
  );
}

const keepBookmark = () => undefined;

function NotionFormSettings({
  clipAction,
  detectExistingPages,
  disabled,
  hasUrlColumn,
  onDetectChange,
}: {
  clipAction: NotionFormInput["clipAction"];
  detectExistingPages: boolean;
  disabled: boolean;
  hasUrlColumn: boolean;
  onDetectChange: (enabled: boolean) => void;
}): React.JSX.Element {
  const id = useId();
  return (
    <>
      <Stack spacing="small">
        <SwitchField
          aria-describedby={`${id}-detection-hint`}
          checked={hasUrlColumn && detectExistingPages}
          disabled={disabled || !hasUrlColumn}
          id={`${id}-detection`}
          label={t("settings.notion.detectExistingPages")}
          onCheckedChange={onDetectChange}
        />
        <Hint id={`${id}-detection-hint`}>
          {t(
            hasUrlColumn
              ? "settings.notion.detectionPending"
              : "settings.notion.detectionNeedsUrlColumn"
          )}
        </Hint>
      </Stack>
      <Field
        htmlFor={`${id}-clip-action`}
        label={t("settings.notion.clipAction")}
      >
        <Select
          disabled={disabled}
          onValueChange={keepBookmark}
          options={[
            { label: t("settings.notion.bookmark"), value: "bookmark" },
            {
              disabled: true,
              label: t("settings.notion.saveWebpagePending"),
              value: "webpage-content",
            },
          ]}
          triggerId={`${id}-clip-action`}
          value={clipAction}
          variant="pattern"
        />
      </Field>
    </>
  );
}

function NotionFormSaveNotice({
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

function NotionSchemaFeedback({
  onRetry,
  schema,
}: {
  onRetry: () => void;
  schema: SchemaLookup;
}): React.JSX.Element {
  return (
    <>
      {schema.status === "loading" ? (
        <ProgressStatus label={t("notionPane.loading")} standalone />
      ) : null}
      {schema.status === "error" ? (
        <>
          <NotionErrorNotice error={schema.error} />
          <ButtonRow>
            <Button onClick={onRetry} type="button" variant="outline">
              {t("notionPane.retry")}
            </Button>
          </ButtonRow>
        </>
      ) : null}
    </>
  );
}

function NotionUrlColumnField({
  disabled,
  id,
  onChange,
  selector,
}: {
  disabled: boolean;
  id: string;
  onChange: (value: string | null) => void;
  selector: NonNullable<ReturnType<typeof readFormEditorInput>["urlSelector"]>;
}): React.JSX.Element | null {
  const { columns, lostUrlColumn, value } = selector;
  const reviewId = `${id}-review`;
  return (
    <Field htmlFor={id} label={t("settings.notion.urlProperty")}>
      <Select
        ariaDescribedBy={lostUrlColumn ? reviewId : undefined}
        ariaInvalid={lostUrlColumn || undefined}
        className="notion-select-trigger"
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
        triggerId={id}
        value={value}
        variant="pattern"
      />
      {lostUrlColumn ? (
        <Hint id={reviewId} role="status">
          {t("settings.notion.reviewUrlProperty")}
        </Hint>
      ) : null}
    </Field>
  );
}
