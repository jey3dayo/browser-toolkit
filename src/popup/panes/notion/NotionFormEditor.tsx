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
  NotionProperty,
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

function reconcilePropertyDraft(
  draft: NotionCreatePageInput,
  properties: NotionProperty[],
  urlPropertyId?: string
) {
  const { values } = readNotionPropertyInput(
    draft.values,
    properties,
    urlPropertyId
  );
  const needsReview =
    values.length !== draft.values.length ||
    values.some((entry, index) => {
      const previous = draft.values[index].value;
      return (
        Array.isArray(entry.value) &&
        Array.isArray(previous) &&
        entry.value.length !== previous.length
      );
    });
  return { input: { ...draft, values }, needsReview };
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
  const [selectedUrlId, setSelectedUrlId] = useState(form?.urlPropertyId);
  const [selection, setSelection] = useState<NotionDatabaseOption | null>(() =>
    form
      ? {
          databaseId: form.databaseId,
          dataSourceId: form.dataSourceId,
          label: form.destinationLabel,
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
  const properties = currentSchema?.properties ?? [];
  const urlProperties = properties.filter(({ type }) => type === "url");
  const urlPropertyId =
    urlProperties.length === 1
      ? urlProperties[0].id
      : urlProperties.find(({ id: propertyId }) => propertyId === selectedUrlId)
          ?.id;
  const draft = inputDraft
    ? reconcilePropertyDraft(inputDraft, properties, urlPropertyId)
    : null;
  const input =
    draft?.input ??
    readNotionPropertyInput(
      form?.defaults ?? [],
      properties,
      urlPropertyId,
      form?.defaultUrl
    );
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
      const next = readNotionPropertyInput(
        toNotionFormDefaults(input, properties, urlPropertyId),
        properties,
        propertyId ?? undefined
      );
      setInputDraft(next);
      setSelectedUrlId(propertyId ?? undefined);
    },
    [input, properties, urlPropertyId]
  );

  const fieldsReady =
    Boolean(currentSchema) &&
    (Boolean(urlPropertyId) || urlProperties.length === 0);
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
      destinationLabel: selectedCandidate?.label ?? selection.label,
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
    needsReview: draft?.needsReview ?? false,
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
    urlProperties,
    urlPropertyId,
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
    urlProperties,
    urlPropertyId,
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
            <Button type="button" onClick={onReload}>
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
          <Hint id={`${id}-name-error`} role="alert">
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
            ...options.map(({ dataSourceId, label }) => ({
              label,
              value: dataSourceId,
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
      {urlProperties.length > 1 ? (
        <Field
          htmlFor={`${id}-url-property`}
          label={t("settings.notion.urlProperty")}
        >
          <Select
            disabled={pending}
            onValueChange={changeUrlColumn}
            options={[
              { label: t("settings.notion.chooseUrlProperty"), value: null },
              ...urlProperties.map((property) => ({
                label: property.name,
                value: property.id,
              })),
            ]}
            required
            triggerId={`${id}-url-property`}
            value={urlPropertyId ?? null}
            variant="pattern"
          />
        </Field>
      ) : null}
      {fieldsReady ? (
        <Fieldset legend={t("settings.notion.initialValues")} spacing="stack">
          {needsReview ? (
            <Hint role="status">{t("settings.notion.reviewDefaults")}</Hint>
          ) : null}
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
        <Button disabled={pending} onClick={onCancel} type="button">
          {t("settings.notion.cancel")}
        </Button>
      </ButtonRow>
    </Form>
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
