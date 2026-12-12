import { Button } from "@/components/shared/Button";
import { Form } from "@/components/shared/Form";
import { ButtonRow, RowBetween, Stack } from "@/components/shared/Layout";
import { Hint, PaneTitle } from "@/components/shared/Typography";
import { t } from "@/i18n";
import { NotionDestinationPicker } from "@/popup/panes/notion/NotionDestinationPicker";
import { NotionErrorNotice } from "@/popup/panes/notion/NotionErrorNotice";
import { NotionFormContentFields } from "@/popup/panes/notion/NotionFormContentFields";
import {
  NotionClipActionField,
  NotionFormSaveNotice,
  NotionFormSettings,
  NotionSchemaFeedback,
  urlColumnControls,
} from "@/popup/panes/notion/NotionFormEditorSections";
import { NotionFormMappings } from "@/popup/panes/notion/NotionFormMappings";
import {
  type NotionFormEditorProps,
  useNotionFormEditor,
} from "@/popup/panes/notion/useNotionFormEditor";

export function NotionFormEditor(
  props: NotionFormEditorProps
): React.JSX.Element {
  const { form, onCancel, onOpenTokenSettings, onReload, runtime, savedToken } =
    props;
  const {
    addField,
    blockErrors,
    blockRows,
    changeDestination,
    changeFieldFlag,
    changeFieldSource,
    changeInput,
    changeUrlColumn,
    clipAction,
    content,
    contentRef,
    coverSource,
    createOption,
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
    rowFieldSources,
    saveError,
    schema,
    selection,
    setBlockRows,
    setClipAction,
    setContent,
    setCoverSource,
    setDetectExistingPages,
    submit,
    submitAttempt,
    submitted,
    unassignedProperties,
    urlPropertyId,
    urlSelector,
  } = useNotionFormEditor(props);
  const urlColumn = urlColumnControls({
    disabled: pending,
    onChange: changeUrlColumn,
    reviewId: `${id}-url-property-review`,
    selector: urlSelector,
  });
  const destinationBusy = pending || schema.status === "loading";

  return (
    <Form
      aria-labelledby={headingId}
      className="notion-editor-inputs notion-form-editor"
      noValidate
      onFormSubmit={submit}
      variant="stack"
    >
      <NotionFormEditorHeading
        editing={Boolean(form)}
        headingId={headingId}
        headingRef={headingRef}
        onTryClip={props.onTryClip}
        tryClipDisabled={destinationBusy || Boolean(props.tryClipDisabled)}
      />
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
      <NotionFormSettings
        detectExistingPages={detectExistingPages}
        disabled={pending || schema.status !== "ready"}
        hasUrlColumn={Boolean(urlPropertyId)}
        newForm={!form}
        onDetectChange={setDetectExistingPages}
        showOptions={Boolean(selection)}
      >
        <NotionDestinationPicker
          current={currentDestination}
          disabled={pending}
          notices={
            <>
              {selection &&
              !resolving &&
              !currentDestination?.label &&
              schema.status !== "error" ? (
                <Stack spacing="small">
                  <Hint role="status">
                    {t("settings.notion.repairDestination")}
                  </Hint>
                  <ButtonRow>
                    <Button onClick={refresh} type="button" variant="outline">
                      {t("settings.notion.refresh")}
                    </Button>
                  </ButtonRow>
                </Stack>
              ) : null}
              {selection ? (
                <NotionSchemaFeedback
                  destination={currentDestination}
                  onRetry={refresh}
                  schema={schema}
                />
              ) : null}
            </>
          }
          onChoose={changeDestination}
          onOpenTokenSettings={onOpenTokenSettings}
          onRefreshCurrent={refresh}
          runtime={runtime}
          savedToken={savedToken}
        />
      </NotionFormSettings>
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
          fieldSources={rowFieldSources}
          input={input}
          key={selection?.dataSourceId}
          needsUrlColumn={needsUrlColumn}
          onChange={changeInput}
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
          urlColumn={urlColumn.select}
          urlColumnNotice={urlColumn.notice}
        />
      ) : null}
      {selection ? (
        <NotionClipActionField
          clipAction={clipAction}
          disabled={pending || schema.status !== "ready"}
          onChange={setClipAction}
        />
      ) : null}
      {selection ? (
        <NotionFormContentFields
          blockErrors={blockErrors}
          blockRows={blockRows}
          clipAction={clipAction}
          content={content}
          disabled={pending || schema.status !== "ready"}
          onBlockRowsChange={setBlockRows}
          onChange={setContent}
          sectionRef={contentRef}
          submitAttempt={submitAttempt}
          submitted={submitted}
        />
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

function NotionFormEditorHeading({
  editing,
  headingId,
  headingRef,
  onTryClip,
  tryClipDisabled,
}: {
  editing: boolean;
  headingId: string;
  headingRef: React.Ref<HTMLHeadingElement>;
  onTryClip?: () => void;
  tryClipDisabled: boolean;
}): React.JSX.Element {
  return (
    <>
      <RowBetween>
        <PaneTitle id={headingId} ref={headingRef} tabIndex={-1}>
          {t(
            editing ? "settings.notion.editorEdit" : "settings.notion.newForm"
          )}
        </PaneTitle>
        {onTryClip ? (
          <Button
            aria-describedby={`${headingId}-try-clip`}
            className="notion-try-clip"
            disabled={tryClipDisabled}
            onClick={onTryClip}
            size="small"
            type="button"
            variant="ghost"
          >
            {t("settings.notion.tryClip")}
          </Button>
        ) : null}
      </RowBetween>
      {onTryClip ? (
        <Hint id={`${headingId}-try-clip`}>
          {t("settings.notion.tryClipHint")}
        </Hint>
      ) : null}
    </>
  );
}
