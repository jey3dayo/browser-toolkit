import { Result } from "@praha/byethrow";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/shared/Button";
import { Field } from "@/components/shared/Field";
import { Form } from "@/components/shared/Form";
import { Input } from "@/components/shared/Input";
import { ButtonRow, Stack } from "@/components/shared/Layout";
import { Select } from "@/components/shared/Select";
import { Hint, PaneSubtitle } from "@/components/shared/Typography";
import { t } from "@/i18n";
import {
  displaySavedDestinationLabel,
  normalizeDestinationOption,
} from "@/popup/panes/notion/destinationLabel";
import {
  type DestinationLookup,
  NotionDestinationPicker,
} from "@/popup/panes/notion/NotionDestinationPicker";
import { NotionErrorNotice } from "@/popup/panes/notion/NotionErrorNotice";
import { NotionFormMappings } from "@/popup/panes/notion/NotionFormMappings";
import {
  EMPTY_NOTION_INPUT,
  readNotionPropertyInput,
  sameNotionInput,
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
  NotionPropertyValue,
} from "@/schemas/notion";

type SchemaLookup =
  | { status: "loading" }
  | { status: "error"; error: NotionError }
  | { status: "ready"; value: NotionDatabaseSchema };

type NotionFormEditorProps = {
  form?: NotionForm;
  stale: boolean;
  onReload: () => void;
  confirmDestinationChange: (proceed: () => void, description: string) => void;
  onCancel: () => void;
  onDirtyChange: (dirty: boolean) => void;
  onSaved: (forms: NotionForm[], focusId: string) => void;
  runtime: PopupRuntime;
};

function useNotionFormLookups(
  runtime: PopupRuntime,
  selection: NotionDatabaseOption | null
) {
  const [destinations, setDestinations] = useState<DestinationLookup>({
    status: "loading",
  });
  const [lastDestinations, setLastDestinations] = useState<
    NotionDatabaseOption[]
  >([]);
  const [schema, setSchema] = useState<SchemaLookup>({ status: "loading" });
  const [lastSchema, setLastSchema] = useState<NotionDatabaseSchema | null>(
    null
  );
  const [knownProperties, setKnownProperties] = useState<
    ReadonlyMap<string, NotionProperty>
  >(new Map());
  const [destinationsAttempt, setDestinationsAttempt] = useState(0);
  const [schemaAttempt, setSchemaAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    sendNotionRequest(runtime, { action: "notionListDatabases" }).then(
      (result) => {
        if (!active) {
          return;
        }
        if (Result.isFailure(result)) {
          setDestinations({ error: result.error, status: "error" });
          return;
        }
        const options = result.value.map(normalizeDestinationOption);
        setLastDestinations(options);
        setDestinations({ status: "ready", value: options });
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
      if (!active) {
        return;
      }
      if (Result.isFailure(result)) {
        setSchema({ error: result.error, status: "error" });
        return;
      }
      const next = result.value;
      if (!sameDestination(selection, next)) {
        setSchema({ error: { kind: "invalid-response" }, status: "error" });
        return;
      }
      setKnownProperties((previous) =>
        mergeKnownProperties(previous, next.properties)
      );
      setLastSchema(next);
      setSchema({ status: "ready", value: next });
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

  const clearSchema = useCallback(() => {
    setKnownProperties(new Map());
    setLastSchema(null);
    setSchema({ status: "loading" });
  }, []);

  return {
    clearSchema,
    destinations,
    knownProperties,
    lastDestinations,
    lastSchema,
    refreshDestinations,
    schema,
  };
}

function sameDestination(
  first: Pick<NotionDatabaseOption, "databaseId" | "dataSourceId"> | null,
  second: Pick<NotionDatabaseOption, "databaseId" | "dataSourceId"> | null
): boolean {
  return (
    first?.databaseId === second?.databaseId &&
    first?.dataSourceId === second?.dataSourceId
  );
}

function mergeKnownProperties(
  previous: ReadonlyMap<string, NotionProperty>,
  properties: NotionProperty[]
): ReadonlyMap<string, NotionProperty> {
  const next = new Map(previous);
  for (const property of properties) {
    const old = previous.get(property.id);
    if ("options" in property && old && "options" in old) {
      const choices = [...old.options, ...property.options];
      next.set(property.id, {
        ...property,
        options: [
          ...new Map(choices.map((option) => [option.id, option])).values(),
        ],
      });
    } else {
      next.set(property.id, property);
    }
  }
  return next;
}

function reviewDefaults(
  before: NotionPropertyValue[],
  properties: NotionProperty[],
  knownProperties: ReadonlyMap<string, NotionProperty>
): string[] {
  const byId = new Map(properties.map((property) => [property.id, property]));
  return before.flatMap((entry) => {
    const property = byId.get(entry.propertyId);
    const known = knownProperties.get(entry.propertyId);
    const label = property?.name ?? known?.name;
    if (!property || property.type !== entry.type) {
      return [label ?? t("settings.notion.unavailableProperty")];
    }
    if (
      !("options" in property) ||
      entry.value === "" ||
      typeof entry.value === "boolean"
    ) {
      return [];
    }
    const chosen = Array.isArray(entry.value) ? entry.value : [entry.value];
    const missing = chosen.filter(
      (id) => !property.options.some((option) => option.id === id)
    );
    return missing.map((id) =>
      t("settings.notion.unavailableChoice", {
        field: property.name,
        option:
          known && "options" in known
            ? (known.options.find((option) => option.id === id)?.name ??
              t("settings.notion.unknownChoice"))
            : t("settings.notion.unknownChoice"),
      })
    );
  });
}

function readFormEditorInput({
  form,
  inputDraft,
  knownProperties,
  schema,
  selectedUrlId,
}: {
  form: NotionForm | undefined;
  inputDraft: NotionCreatePageInput | null;
  knownProperties: ReadonlyMap<string, NotionProperty>;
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
  const lostUrlColumn = Boolean(selectedUrlId && !selectedUrlProperty);
  const needsUrlColumn =
    lostUrlColumn || (selectedUrlId === undefined && urlProperties.length > 1);
  const urlSelector =
    urlProperties.length > 0 || lostUrlColumn
      ? {
          columns: urlProperties,
          lostUrlColumn,
          value: urlPropertyId ?? (needsUrlColumn ? null : ""),
        }
      : null;
  const defaults = form?.defaults ?? [];
  const { input: storedInput } = readNotionPropertyInput(
    defaults,
    properties,
    form?.urlPropertyId,
    form?.defaultUrl
  );
  const draftEntries = inputDraft?.values;
  const { input: currentDraft } = readNotionPropertyInput(
    draftEntries ?? [],
    properties,
    urlPropertyId
  );
  const lostDefaults = schema
    ? reviewDefaults(
        [
          ...defaults.filter(
            (entry) =>
              !draftEntries?.some(
                (draft) => draft.propertyId === entry.propertyId
              )
          ),
          ...(draftEntries ?? []),
        ],
        properties,
        knownProperties
      )
    : [];
  return {
    input: inputDraft
      ? { ...inputDraft, values: currentDraft.values }
      : storedInput,
    lostDefaults,
    needsUrlColumn,
    properties,
    urlPropertyId,
    urlSelector,
  };
}

function useNotionFormEditor({
  confirmDestinationChange,
  form,
  onDirtyChange,
  onSaved,
  runtime,
  stale,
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
    form ? (form.urlPropertyId ?? null) : undefined
  );
  const [selection, setSelection] = useState<NotionDatabaseOption | null>(() =>
    form
      ? {
          databaseId: form.databaseId,
          dataSourceId: form.dataSourceId,
          label: displaySavedDestinationLabel(form),
        }
      : null
  );
  useEffect(() => {
    nameRef.current?.focus();
  }, []);

  const {
    clearSchema,
    destinations,
    knownProperties,
    lastDestinations,
    lastSchema,
    refreshDestinations,
    schema,
  } = useNotionFormLookups(runtime, selection);
  const selectedCandidate = lastDestinations.find((destination) =>
    sameDestination(destination, selection)
  );
  const currentDestination =
    selectedCandidate && selection
      ? {
          ...selectedCandidate,
          label: selectedCandidate.label || selection.label,
        }
      : selection;
  const currentSchema = sameDestination(lastSchema, selection)
    ? lastSchema
    : null;
  const destinationForm =
    form && sameDestination(form, selection) ? form : undefined;
  const {
    input,
    lostDefaults,
    needsUrlColumn,
    properties,
    urlPropertyId,
    urlSelector,
  } = readFormEditorInput({
    form: destinationForm,
    inputDraft,
    knownProperties,
    schema: currentSchema,
    selectedUrlId,
  });
  const errors = validateNotionPropertyInput(input, properties, false);
  const nameError = submitted && !name.trim();
  const dirty =
    name !== (form?.name ?? "") ||
    !sameDestination(selection, form ?? null) ||
    selectedUrlId !== (form ? (form.urlPropertyId ?? null) : undefined) ||
    Boolean(
      inputDraft &&
        !sameNotionInput(
          input,
          readNotionPropertyInput(
            destinationForm?.defaults ?? [],
            properties,
            destinationForm?.urlPropertyId,
            destinationForm?.defaultUrl
          ).input
        )
    );

  useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange]);

  const changeDestination = useCallback(
    (next: NotionDatabaseOption) => {
      if (saving.current || sameDestination(next, selection)) {
        return;
      }
      const proceed = () => {
        setSelection(next);
        clearSchema();
        setSelectedUrlId(undefined);
        setInputDraft(EMPTY_NOTION_INPUT);
        setSubmitted(false);
        setSaveError(null);
      };
      const assigned = new Set(
        toNotionFormDefaults(input, properties, urlPropertyId).map(
          ({ propertyId }) => propertyId
        )
      );
      const mappedUrl = selectedUrlId || urlPropertyId;
      if (mappedUrl) {
        assigned.add(mappedUrl);
      }
      const names = [
        ...new Set(
          [...assigned].map(
            (propertyId) =>
              knownProperties.get(propertyId)?.name ??
              t("settings.notion.unavailableProperty")
          )
        ),
      ];
      if (input.url && !urlPropertyId) {
        names.push(t("notionPane.url"));
      }
      if (!currentSchema && destinationForm?.defaults.length) {
        names.push(t("settings.notion.unavailableProperty"));
      }
      if (names.length === 0) {
        proceed();
        return;
      }
      confirmDestinationChange(
        proceed,
        t("settings.notion.destinationChanges", { fields: names.join("、") })
      );
    },
    [
      clearSchema,
      confirmDestinationChange,
      currentSchema,
      destinationForm,
      input,
      knownProperties,
      properties,
      selectedUrlId,
      selection,
      urlPropertyId,
    ]
  );

  const changeUrlColumn = useCallback(
    (propertyId: string | null) => {
      if (propertyId === null) {
        return;
      }
      const { input: next } = readNotionPropertyInput(
        toNotionFormDefaults(input, properties, urlPropertyId),
        properties,
        propertyId || undefined
      );
      setInputDraft({ ...next, url: next.url || input.url });
      setSelectedUrlId(propertyId || null);
    },
    [input, properties, urlPropertyId]
  );

  const formUnavailable =
    !currentSchema || schema.status !== "ready" || needsUrlColumn || stale;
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
    const listedDestination = selectedCandidate?.label
      ? selectedCandidate
      : undefined;
    const destination = listedDestination ?? selection;
    const savedDestination = listedDestination ? undefined : destinationForm;
    const labelResolved = savedDestination
      ? savedDestination.destinationLabelResolved
      : destination.identifiable !== undefined;
    const formInput: NotionFormInput = {
      clipAction: "bookmark",
      databaseId: selection.databaseId,
      dataSourceId: selection.dataSourceId,
      defaults: toNotionFormDefaults(input, properties, urlPropertyId),
      defaultUrl: !urlPropertyId && input.url ? input.url : undefined,
      destinationLabel: savedDestination?.destinationLabel ?? destination.label,
      ...(labelResolved && { destinationLabelResolved: labelResolved }),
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
    destinationForm,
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
    changeDestination,
    changeUrlColumn,
    currentDestination,
    destinations,
    errors,
    formUnavailable,
    headingId,
    id,
    input,
    lostDefaults,
    name,
    nameError,
    nameRef,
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
    changeDestination,
    changeUrlColumn,
    currentDestination,
    destinations,
    errors,
    formUnavailable,
    headingId,
    id,
    input,
    name,
    nameError,
    nameRef,
    lostDefaults,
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
      className="notion-editor-inputs notion-form-editor"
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
      <NotionDestinationPicker
        current={currentDestination}
        destinations={destinations}
        disabled={pending}
        onChoose={changeDestination}
        onRefresh={refreshDestinations}
      />
      {selection ? (
        <NotionSchemaFeedback onRetry={refreshDestinations} schema={schema} />
      ) : null}
      {lostDefaults.length > 0 ? (
        <Hint role="status">
          {t("settings.notion.reviewDefaults")} {lostDefaults.join("、")}
        </Hint>
      ) : null}
      {properties.length > 0 ? (
        <NotionFormMappings
          disabled={pending}
          errors={submitted ? errors : undefined}
          input={input}
          key={selection?.dataSourceId}
          onChange={setInputDraft}
          properties={properties}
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
      {saveError && saveError.kind !== "stale-form" ? (
        <NotionErrorNotice error={saveError} />
      ) : null}
      <ButtonRow className="notion-form-footer">
        <Button
          disabled={pending || formUnavailable}
          type="submit"
          variant="primary"
        >
          {t("settings.notion.saveForm")}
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
        <Hint role="status">{t("notionPane.loading")}</Hint>
      ) : null}
      {schema.status === "error" ? (
        <>
          <NotionErrorNotice error={schema.error} />
          <Button onClick={onRetry} type="button" variant="ghost">
            {t("notionPane.retry")}
          </Button>
        </>
      ) : null}
      <Hint>
        {t("settings.notion.clipAction")} · {t("settings.notion.bookmark")}
      </Hint>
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
