import { Result } from "@praha/byethrow";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/shared/Button";
import { Field } from "@/components/shared/Field";
import { Fieldset } from "@/components/shared/Fieldset";
import { Form } from "@/components/shared/Form";
import { Input } from "@/components/shared/Input";
import { ButtonRow, Stack } from "@/components/shared/Layout";
import { Select } from "@/components/shared/Select";
import { Hint, PaneSubtitle } from "@/components/shared/Typography";
import { t } from "@/i18n";
import { displayDestinationLabel } from "@/popup/panes/notion/destinationLabel";
import { NotionErrorNotice } from "@/popup/panes/notion/NotionErrorNotice";
import { NotionPropertyFields } from "@/popup/panes/notion/NotionPropertyFields";
import {
  EMPTY_NOTION_INPUT,
  readNotionPropertyInput,
  toNotionFormDefaults,
  validateNotionPropertyInput,
} from "@/popup/panes/notion/notionPropertyValues";
import { sendNotionRequest } from "@/popup/panes/notion/notionRuntime";
import type { PopupRuntime } from "@/popup/runtime";
import type {
  NotionCreatePageInput,
  NotionDatabaseOption,
  NotionDatabaseSchema,
  NotionError,
  NotionForm,
  NotionFormInput,
} from "@/schemas/notion";

type LoadState<T> =
  | { status: "loading" }
  | { status: "error"; error: NotionError }
  | { status: "ready"; value: T };

type NotionFormEditorProps = {
  form?: NotionForm;
  stale: boolean;
  onReload: () => void;
  onCancel: () => void;
  onSaved: (forms: NotionForm[], focusId: string) => void;
  runtime: PopupRuntime;
};

function useNotionFormLookups(
  runtime: PopupRuntime,
  selection: NotionDatabaseOption | null
) {
  const [destinations, setDestinations] = useState<
    LoadState<NotionDatabaseOption[]>
  >({ status: "loading" });
  const [schema, setSchema] = useState<LoadState<NotionDatabaseSchema>>({
    status: "loading",
  });
  const [destinationsAttempt, setDestinationsAttempt] = useState(0);
  const [schemaAttempt, setSchemaAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    sendNotionRequest(runtime, { action: "notionListDatabases" }).then(
      (result) => {
        if (active) {
          setDestinations(
            Result.isSuccess(result)
              ? { status: "ready", value: result.value }
              : { error: result.error, status: "error" }
          );
        }
      }
    );
    return () => {
      active = false;
    };
  }, [destinationsAttempt, runtime]);

  useEffect(() => {
    if (!selection) {
      return;
    }
    let active = true;
    sendNotionRequest(runtime, {
      action: "notionGetDatabaseSchema",
      databaseId: selection.databaseId,
      dataSourceId: selection.dataSourceId,
    }).then((result) => {
      if (active) {
        setSchema(
          Result.isSuccess(result)
            ? { status: "ready", value: result.value }
            : { error: result.error, status: "error" }
        );
      }
    });
    return () => {
      active = false;
    };
  }, [runtime, schemaAttempt, selection]);

  const refreshDestinations = useCallback(() => {
    setDestinations({ status: "loading" });
    setDestinationsAttempt((value) => value + 1);
    if (selection) {
      setSchema({ status: "loading" });
      setSchemaAttempt((value) => value + 1);
    }
  }, [selection]);

  return { destinations, refreshDestinations, schema, setSchema };
}

function readFormEditorInput({
  form,
  inputDraft,
  schema,
  selectedUrlId,
}: {
  form: NotionForm | undefined;
  inputDraft: NotionCreatePageInput | null;
  schema: NotionDatabaseSchema | null;
  selectedUrlId: string | null | undefined;
}) {
  const properties = schema?.properties ?? [];
  const urlProperties = properties.filter(({ type }) => type === "url");
  const selectedUrlProperty = urlProperties.find(
    ({ id }) => id === selectedUrlId
  );
  const urlPropertyId =
    selectedUrlProperty?.id ??
    (selectedUrlId === undefined && urlProperties.length === 1
      ? urlProperties[0].id
      : undefined);
  const lostUrlColumn = Boolean(
    schema && selectedUrlId && !selectedUrlProperty
  );
  const storedUrlId = form?.urlPropertyId;
  const lostStoredUrlColumn =
    storedUrlId !== undefined &&
    !urlProperties.some(({ id }) => id === storedUrlId);
  const changedUrlMapping = lostUrlColumn || lostStoredUrlColumn;
  const needsUrlColumn =
    changedUrlMapping && !urlPropertyId && urlProperties.length > 0;
  const urlSelector =
    urlProperties.length > 1 || (urlProperties.length > 0 && changedUrlMapping)
      ? { columns: urlProperties, needsUrlColumn }
      : null;
  const defaults = readNotionPropertyInput(
    form?.defaults ?? [],
    properties,
    storedUrlId,
    form?.defaultUrl
  );
  const draft = inputDraft
    ? readNotionPropertyInput(inputDraft.values, properties, urlPropertyId)
    : null;
  return {
    fieldsReady:
      Boolean(schema) && (Boolean(urlPropertyId) || urlProperties.length === 0),
    input:
      inputDraft && draft
        ? { ...inputDraft, values: draft.input.values }
        : defaults.input,
    needsReview: Boolean(
      schema && (defaults.needsReview || draft?.needsReview || lostUrlColumn)
    ),
    properties,
    urlPropertyId,
    urlSelector,
  };
}

function useNotionFormEditor({
  form,
  stale,
  onSaved,
  runtime,
}: NotionFormEditorProps) {
  const id = useId();
  const headingId = `${id}-heading`;
  const nameRef = useRef<HTMLInputElement | null>(null);
  const saving = useRef<boolean>(false);
  const [pending, setPending] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [saveError, setSaveError] = useState<NotionError | null>(null);
  const [name, setName] = useState(form?.name ?? "");
  const [inputDraft, setInputDraft] = useState<NotionCreatePageInput | null>(
    null
  );
  const [selectedUrlId, setSelectedUrlId] = useState<string | null | undefined>(
    form?.urlPropertyId
  );
  const [selection, setSelection] = useState<NotionDatabaseOption | null>(() =>
    form
      ? {
          databaseId: form.databaseId,
          dataSourceId: form.dataSourceId,
          label: displayDestinationLabel(form.destinationLabel),
        }
      : null
  );
  useEffect(() => {
    nameRef.current?.focus();
  }, []);

  const { destinations, refreshDestinations, schema, setSchema } =
    useNotionFormLookups(runtime, selection);

  const candidates = destinations.status === "ready" ? destinations.value : [];
  const selectedCandidate = candidates.find(
    (destination) => destination.dataSourceId === selection?.dataSourceId
  );
  const options =
    selection && !selectedCandidate ? [selection, ...candidates] : candidates;
  const currentSchema =
    schema.status === "ready" &&
    schema.value.dataSourceId === selection?.dataSourceId &&
    schema.value.databaseId === selection.databaseId
      ? schema.value
      : null;
  const {
    fieldsReady,
    input,
    needsReview,
    properties,
    urlPropertyId,
    urlSelector,
  } = readFormEditorInput({
    form: form?.dataSourceId === selection?.dataSourceId ? form : undefined,
    inputDraft,
    schema: currentSchema,
    selectedUrlId,
  });
  const needsUrlColumn = urlSelector?.needsUrlColumn;
  const errors = validateNotionPropertyInput(input, properties, false);
  const nameError = submitted && !name.trim();

  const changeDestination = useCallback(
    (sourceId: string | null) => {
      const next = options.find(
        ({ dataSourceId }) => dataSourceId === sourceId
      );
      if (
        sourceId !== null &&
        (!next || next.dataSourceId === selection?.dataSourceId)
      ) {
        return;
      }
      setSelection(next ?? null);
      setSchema({ status: "loading" });
      setSelectedUrlId(undefined);
      setInputDraft(EMPTY_NOTION_INPUT);
      setSubmitted(false);
      setSaveError(null);
    },
    [options, selection, setSchema]
  );

  const changeUrlColumn = useCallback(
    (propertyId: string | null) => {
      const { input: next } = readNotionPropertyInput(
        toNotionFormDefaults(input, properties, urlPropertyId),
        properties,
        propertyId ?? undefined
      );
      setInputDraft(
        needsUrlColumn ? { ...next, url: input.url || next.url } : next
      );
      setSelectedUrlId(propertyId);
    },
    [input, needsUrlColumn, properties, urlPropertyId]
  );

  const formUnavailable = !fieldsReady || stale;
  const valid =
    name.trim().length > 0 &&
    !errors.title &&
    !errors.url &&
    errors.properties.size === 0;

  const submit = useCallback(async () => {
    setSubmitted(true);
    if (saving.current || formUnavailable || !selection || !valid) {
      return;
    }
    saving.current = true;
    setPending(true);
    setSaveError(null);
    const formInput: NotionFormInput = {
      clipAction: "bookmark",
      databaseId: selection.databaseId,
      dataSourceId: selection.dataSourceId,
      defaults: toNotionFormDefaults(input, properties, urlPropertyId),
      defaultUrl: !urlPropertyId && input.url ? input.url : undefined,
      destinationLabel: displayDestinationLabel(
        selectedCandidate?.label ?? selection.label
      ),
      id: form?.id ?? crypto.randomUUID(),
      name: name.trim(),
      urlPropertyId,
    };
    const result = await sendNotionRequest(runtime, {
      action: "notionMutateForm",
      mutation: form
        ? {
            form: { ...formInput, revision: form.revision },
            operation: "update",
          }
        : { form: formInput, operation: "create" },
    });
    saving.current = false;
    setPending(false);
    if (Result.isFailure(result)) {
      setSaveError(result.error);
      return;
    }
    onSaved(result.value, formInput.id);
  }, [
    form,
    formUnavailable,
    input,
    name,
    onSaved,
    properties,
    runtime,
    selectedCandidate,
    selection,
    urlPropertyId,
    valid,
  ]);

  return {
    candidates,
    changeDestination,
    changeUrlColumn,
    destinations,
    errors,
    fieldsReady,
    formUnavailable,
    headingId,
    id,
    input,
    name,
    nameError,
    nameRef,
    needsReview,
    options,
    pending,
    properties,
    refreshDestinations,
    saveError,
    schema,
    selection,
    setInputDraft,
    setName,
    submit,
    submitted,
    urlPropertyId,
    urlSelector,
  };
}

export function NotionFormEditor(
  props: NotionFormEditorProps
): React.JSX.Element {
  const { form, onCancel, onReload, stale } = props;
  const {
    candidates,
    changeDestination,
    changeUrlColumn,
    destinations,
    errors,
    fieldsReady,
    formUnavailable,
    headingId,
    id,
    input,
    name,
    nameError,
    nameRef,
    needsReview,
    options,
    pending,
    properties,
    refreshDestinations,
    saveError,
    schema,
    selection,
    setInputDraft,
    setName,
    submit,
    submitted,
    urlPropertyId,
    urlSelector,
  } = useNotionFormEditor(props);

  return (
    <Form
      aria-labelledby={headingId}
      noValidate
      onFormSubmit={submit}
      variant="stack"
    >
      <PaneSubtitle id={headingId}>
        {t(form ? "settings.notion.editorEdit" : "settings.notion.newForm")}
      </PaneSubtitle>
      {stale || saveError?.kind === "stale-form" ? (
        <Stack spacing="small">
          <NotionErrorNotice error={{ kind: "stale-form" }} />
          <ButtonRow>
            <Button onClick={onReload} type="button" variant="ghost">
              {t("notionPane.retry")}
            </Button>
          </ButtonRow>
        </Stack>
      ) : null}
      <Field htmlFor={`${id}-name`} label={t("settings.notion.formName")}>
        <Input
          aria-describedby={nameError ? `${id}-name-error` : undefined}
          aria-invalid={nameError || undefined}
          disabled={pending}
          id={`${id}-name`}
          onValueChange={setName}
          ref={nameRef}
          required
          value={name}
        />
        {nameError ? (
          <Hint className="hint--danger" id={`${id}-name-error`} role="alert">
            {t("settings.notion.nameRequired")}
          </Hint>
        ) : null}
      </Field>
      <Field
        htmlFor={`${id}-destination`}
        label={t("settings.notion.destination")}
      >
        <Select
          disabled={pending || destinations.status === "loading"}
          onValueChange={changeDestination}
          options={[
            { label: t("settings.notion.chooseDestination"), value: null },
            ...options.map((option) => ({
              disabled:
                option.identifiable === false &&
                option.dataSourceId !== selection?.dataSourceId,
              label: displayDestinationLabel(option.label),
              value: option.dataSourceId,
            })),
          ]}
          required
          triggerId={`${id}-destination`}
          value={selection?.dataSourceId ?? null}
          variant="pattern"
        />
        <ButtonRow>
          <Button
            disabled={pending || destinations.status === "loading"}
            onClick={refreshDestinations}
            type="button"
            variant="ghost"
          >
            {t("settings.notion.refresh")}
          </Button>
        </ButtonRow>
      </Field>
      <NotionDestinationFeedback
        destinations={destinations}
        hasCandidates={candidates.length > 0}
        hasSelection={Boolean(selection)}
        schema={schema}
      />
      <NotionUrlColumnField
        disabled={pending}
        id={`${id}-url-property`}
        onChange={changeUrlColumn}
        selector={urlSelector}
        value={urlPropertyId ?? null}
      />
      {needsReview && !urlSelector?.needsUrlColumn ? (
        <Hint role="status">{t("settings.notion.reviewDefaults")}</Hint>
      ) : null}
      {fieldsReady ? (
        <Fieldset legend={t("settings.notion.initialValues")} spacing="stack">
          <NotionPropertyFields
            properties={properties}
            urlPropertyId={urlPropertyId}
            disabled={pending}
            errors={submitted ? errors : undefined}
            input={input}
            onChange={setInputDraft}
          />
        </Fieldset>
      ) : null}
      <Hint>
        {t("settings.notion.clipAction")} · {t("settings.notion.bookmark")}
      </Hint>
      {saveError && saveError.kind !== "stale-form" ? (
        <NotionErrorNotice error={saveError} />
      ) : null}
      <ButtonRow>
        <Button
          disabled={pending || formUnavailable}
          type="submit"
          variant="primary"
        >
          {t("common.save")}
        </Button>
        <Button
          disabled={pending}
          onClick={onCancel}
          type="button"
          variant="ghost"
        >
          {t("settings.notion.cancel")}
        </Button>
      </ButtonRow>
    </Form>
  );
}

function NotionUrlColumnField({
  disabled,
  id,
  onChange,
  selector,
  value,
}: {
  disabled: boolean;
  id: string;
  onChange: (value: string | null) => void;
  selector: ReturnType<typeof readFormEditorInput>["urlSelector"];
  value: string | null;
}): React.JSX.Element | null {
  if (!selector) {
    return null;
  }
  const { columns, needsUrlColumn } = selector;
  const reviewId = `${id}-review`;
  return (
    <Field htmlFor={id} label={t("settings.notion.urlProperty")}>
      <Select
        ariaDescribedBy={needsUrlColumn ? reviewId : undefined}
        ariaInvalid={needsUrlColumn || undefined}
        disabled={disabled}
        onValueChange={onChange}
        options={[
          { label: t("settings.notion.chooseUrlProperty"), value: null },
          ...columns.map(({ name, id: propertyId }) => ({
            label: name,
            value: propertyId,
          })),
        ]}
        required
        triggerId={id}
        value={value}
        variant="pattern"
      />
      {needsUrlColumn ? (
        <Hint id={reviewId} role="status">
          {t("settings.notion.reviewUrlProperty")}
        </Hint>
      ) : null}
    </Field>
  );
}

function NotionDestinationFeedback({
  destinations,
  hasCandidates,
  hasSelection,
  schema,
}: {
  destinations: LoadState<NotionDatabaseOption[]>;
  hasCandidates: boolean;
  hasSelection: boolean;
  schema: LoadState<NotionDatabaseSchema>;
}): React.JSX.Element {
  return (
    <>
      {destinations.status === "loading" ? (
        <Hint role="status">{t("notionPane.loading")}</Hint>
      ) : null}
      {destinations.status === "error" ? (
        <NotionErrorNotice error={destinations.error} />
      ) : null}
      {destinations.status === "ready" && !hasCandidates ? (
        <Hint>{t("settings.notion.noDestinations")}</Hint>
      ) : null}
      {hasSelection && schema.status === "loading" ? (
        <Hint role="status">{t("notionPane.loading")}</Hint>
      ) : null}
      {hasSelection && schema.status === "error" ? (
        <NotionErrorNotice error={schema.error} />
      ) : null}
    </>
  );
}
