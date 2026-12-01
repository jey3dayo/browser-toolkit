import { Result } from "@praha/byethrow";
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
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
import {
  EMPTY_NOTION_INPUT,
  readNotionPropertyInput,
  sameNotionInput,
  toNotionFormDefaults,
  validateNotionPropertyInput,
} from "@/popup/panes/notion/notionPropertyValues";
import { sendNotionRequest } from "@/popup/panes/notion/notionRuntime";
import { useNotionDestinations } from "@/popup/panes/notion/useNotionDestinations";
import type { PopupRuntime } from "@/popup/runtime";
import type {
  NotionCreatePageInput,
  NotionDatabaseDestination,
  NotionDatabaseOption,
  NotionDatabaseSchema,
  NotionError,
  NotionFieldMapping,
  NotionFieldSource,
  NotionForm,
  NotionFormInput,
  NotionProperty,
  NotionPropertyValue,
} from "@/schemas/notion";
import { NOTION_FORM_SCHEMA_VERSION } from "@/schemas/notion";
import { notionDestinationId } from "@/utils/notion_destination";

type SchemaLookup =
  | { status: "loading" }
  | { status: "error"; error: NotionError }
  | { status: "ready"; value: NotionDatabaseSchema };

type NotionFormEditorProps = {
  form?: NotionForm;
  knownDestination?: NotionDatabaseOption;
  savedToken: string | null;
  stale: boolean;
  onReload: () => void;
  confirmDestinationChange: (proceed: () => void, description: string) => void;
  onCancel: () => void;
  onDirtyChange: (dirty: boolean) => void;
  onSaved: (forms: NotionForm[], focusId: string) => void;
  runtime: PopupRuntime;
};

function useNotionFormSchema(
  runtime: PopupRuntime,
  selection: NotionDatabaseDestination | null,
  savedToken: string | null
) {
  const [loadedSchema, setLoadedSchema] = useState<{
    lookup: SchemaLookup;
    runtime: PopupRuntime;
    savedToken: string;
    selection: NotionDatabaseDestination;
  } | null>(null);
  const [lastSchema, setLastSchema] = useState<NotionDatabaseSchema | null>(
    null
  );
  const [knownProperties, setKnownProperties] = useState<
    ReadonlyMap<string, NotionProperty>
  >(new Map());
  const [schemaAttempt, setSchemaAttempt] = useState(0);
  let schema: SchemaLookup = { status: "loading" };
  if (!savedToken) {
    schema = { error: { kind: "token-missing" }, status: "error" };
  } else if (
    loadedSchema?.runtime === runtime &&
    loadedSchema.savedToken === savedToken &&
    loadedSchema.selection === selection
  ) {
    ({ lookup: schema } = loadedSchema);
  }

  useEffect(() => {
    if (!(selection && savedToken)) {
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
      const setSchema = (lookup: SchemaLookup) =>
        setLoadedSchema({ lookup, runtime, savedToken, selection });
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
  }, [runtime, savedToken, schemaAttempt, selection]);

  const refreshSchema = useCallback(() => {
    setLoadedSchema(null);
    setSchemaAttempt((value) => value + 1);
  }, []);

  const clearSchema = useCallback(() => {
    setKnownProperties(new Map());
    setLastSchema(null);
    setLoadedSchema(null);
  }, []);

  return {
    clearSchema,
    knownProperties,
    lastSchema,
    refreshSchema,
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

function reconcileFieldSources(
  fieldSources: NotionFieldMapping[],
  schema: NotionDatabaseSchema | null,
  knownProperties: ReadonlyMap<string, NotionProperty>,
  urlPropertyId?: string
) {
  if (!schema) {
    return { currentFieldSources: [], lostSources: [] };
  }
  const byId = new Map(
    schema.properties.map((property) => [property.id, property])
  );
  const currentFieldSources: NotionFieldMapping[] = [];
  const lostSources: string[] = [];
  for (const entry of fieldSources) {
    const { propertyId, type } = entry;
    const property = byId.get(propertyId);
    if (property?.type === type && propertyId !== urlPropertyId) {
      currentFieldSources.push(entry);
    } else {
      lostSources.push(
        property?.name ??
          knownProperties.get(propertyId)?.name ??
          t("settings.notion.unavailableProperty")
      );
    }
  }
  return { currentFieldSources, lostSources };
}

function readFormEditorInput({
  fieldSources,
  form,
  inputDraft,
  knownProperties,
  schema,
  selectedUrlId,
}: {
  fieldSources: NotionFieldMapping[];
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
  const lostFixedValues = schema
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
  const { currentFieldSources, lostSources } = reconcileFieldSources(
    fieldSources,
    schema,
    knownProperties,
    urlPropertyId
  );
  return {
    currentFieldSources,
    input: inputDraft
      ? { ...inputDraft, values: currentDraft.values }
      : storedInput,
    lostDefaults: [...new Set([...lostFixedValues, ...lostSources])],
    needsUrlColumn,
    properties,
    urlPropertyId,
    urlSelector,
  };
}

function discardedAssignments({
  detectExistingPages,
  input,
  knownProperties,
  lostDefaults,
  mappedUrl,
  properties,
  storedDefaults,
  urlPropertyId,
}: {
  detectExistingPages: boolean;
  input: NotionCreatePageInput;
  knownProperties: ReadonlyMap<string, NotionProperty>;
  lostDefaults: string[];
  mappedUrl?: string;
  properties: NotionProperty[];
  storedDefaults: NotionPropertyValue[];
  urlPropertyId?: string;
}): string[] {
  const title = properties.find(({ type }) => type === "title");
  const defaults = title
    ? toNotionFormDefaults(input, properties, urlPropertyId)
    : storedDefaults;
  const propertyIds = new Set(defaults.map(({ propertyId }) => propertyId));
  if (title) {
    propertyIds.add(title.id);
  }
  if (mappedUrl) {
    propertyIds.add(mappedUrl);
  }

  return [
    ...new Set([
      ...[...propertyIds].map(
        (id) =>
          knownProperties.get(id)?.name ??
          t("settings.notion.unavailableProperty")
      ),
      ...lostDefaults,
      ...(title ? [] : [t("settings.notion.pageTitle")]),
      ...(mappedUrl ? [] : [t("notionPane.url")]),
      ...(detectExistingPages
        ? [t("settings.notion.detectExistingPages")]
        : []),
    ]),
  ];
}

function getReloadError(
  stale: boolean,
  error: NotionError | null
): NotionError | null {
  if (stale) {
    return { kind: "stale-form" };
  }
  return error?.kind === "stale-form" || error?.kind === "conflict"
    ? error
    : null;
}

function useNotionEditorDestination(
  runtime: PopupRuntime,
  selection: NotionDatabaseDestination | null,
  savedToken: string | null,
  knownDestination?: NotionDatabaseOption
) {
  const [refreshRequested, setRefreshRequested] = useState(false);
  const displayed =
    !refreshRequested &&
    knownDestination &&
    sameDestination(knownDestination, selection)
      ? knownDestination
      : undefined;
  const pairs = useMemo(
    () => (selection && !displayed ? [selection] : null),
    [displayed, selection]
  );
  const { loading, options, refresh } = useNotionDestinations(
    runtime,
    pairs,
    savedToken
  );
  const resolvedDestination =
    displayed ?? (selection && options?.get(notionDestinationId(selection)));
  const refreshName = useCallback(() => {
    setRefreshRequested(true);
    refresh();
  }, [refresh]);

  return {
    currentDestination:
      resolvedDestination ?? (selection && { ...selection, label: "" }),
    refreshName,
    resolvedDestination,
    resolving: loading,
  };
}

function useNotionFormEditor({
  confirmDestinationChange,
  form,
  knownDestination,
  onDirtyChange,
  onSaved,
  runtime,
  savedToken,
  stale,
}: NotionFormEditorProps) {
  const id = useId();
  const headingId = `${id}-heading`;
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  const saving = useRef<boolean>(false);
  const [pending, setPending] = useState(false);
  const [formId] = useState(() => form?.id ?? crypto.randomUUID());
  const clipAction = form?.clipAction ?? "bookmark";
  const [detectExistingPages, setDetectExistingPages] = useState(
    form?.detectExistingPages ?? false
  );
  const [coverSource, setCoverSource] = useState(form?.coverSource);
  const [fieldSources, setFieldSources] = useState<NotionFieldMapping[]>(
    () => form?.fieldSources ?? []
  );
  const [submitted, setSubmitted] = useState(false);
  const [saveError, setSaveError] = useState<NotionError | null>(null);
  const [inputDraft, setInputDraft] = useState<NotionCreatePageInput | null>(
    null
  );
  const initialUrlId = form && (form.urlPropertyId ?? null);
  const [selectedUrlId, setSelectedUrlId] = useState(initialUrlId);
  const [selection, setSelection] = useState<NotionDatabaseDestination | null>(
    () =>
      form
        ? {
            databaseId: form.databaseId,
            dataSourceId: form.dataSourceId,
          }
        : null
  );
  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  const { clearSchema, knownProperties, lastSchema, refreshSchema, schema } =
    useNotionFormSchema(runtime, selection, savedToken);
  const { currentDestination, refreshName, resolvedDestination, resolving } =
    useNotionEditorDestination(
      runtime,
      selection,
      savedToken,
      knownDestination
    );
  const refresh = useCallback(() => {
    refreshName();
    refreshSchema();
  }, [refreshName, refreshSchema]);
  const currentSchema = sameDestination(lastSchema, selection)
    ? lastSchema
    : null;
  const destinationForm =
    form && sameDestination(form, selection) ? form : undefined;
  const {
    currentFieldSources,
    input,
    lostDefaults,
    needsUrlColumn,
    properties,
    urlPropertyId,
    urlSelector,
  } = useMemo(
    () =>
      readFormEditorInput({
        fieldSources,
        form: destinationForm,
        inputDraft,
        knownProperties,
        schema: currentSchema,
        selectedUrlId,
      }),
    [
      currentSchema,
      destinationForm,
      fieldSources,
      inputDraft,
      knownProperties,
      selectedUrlId,
    ]
  );
  const changeFieldSource = useCallback(
    (property: NotionProperty, source: NotionFieldSource | undefined) => {
      const { id: propertyId, type } = property;
      setFieldSources((current) => [
        ...current.filter((entry) => entry.propertyId !== propertyId),
        ...(source ? [{ propertyId, source, type }] : []),
      ]);
      const keepText =
        type === "rich_text" && (source === "fixed" || source === "page-title");
      const values = input.values.filter(
        (entry) => keepText || entry.propertyId !== propertyId
      );
      if (type === "checkbox" && source === "fixed") {
        values.push({ propertyId, type, value: false });
      }
      setInputDraft({
        ...input,
        title:
          type === "title" && source !== "fixed" && source !== "page-title"
            ? ""
            : input.title,
        values,
      });
    },
    [input]
  );
  const errors = validateNotionPropertyInput(input, properties, false);
  const dirty =
    !sameDestination(selection, form ?? null) ||
    detectExistingPages !== (form?.detectExistingPages ?? false) ||
    selectedUrlId !== initialUrlId ||
    coverSource !== form?.coverSource ||
    JSON.stringify(fieldSources) !== JSON.stringify(form?.fieldSources ?? []) ||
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
        setSelection({
          databaseId: next.databaseId,
          dataSourceId: next.dataSourceId,
        });
        clearSchema();
        setSelectedUrlId(undefined);
        setDetectExistingPages(false);
        setInputDraft(EMPTY_NOTION_INPUT);
        setCoverSource(undefined);
        setFieldSources([]);
        setSubmitted(false);
        setSaveError((error) => getReloadError(false, error));
      };
      const names = selection
        ? [
            ...discardedAssignments({
              detectExistingPages,
              input,
              knownProperties,
              lostDefaults,
              mappedUrl: selectedUrlId || urlPropertyId,
              properties,
              storedDefaults: destinationForm?.defaults ?? [],
              urlPropertyId,
            }),
            ...currentFieldSources
              .map(
                ({ propertyId }) =>
                  properties.find(
                    ({ id: currentId }) => currentId === propertyId
                  )?.name
              )
              .filter(Boolean),
            ...(coverSource ? [t("notionPane.cover")] : []),
          ]
        : [];
      if (names.length === 0) {
        proceed();
        return;
      }
      confirmDestinationChange(
        proceed,
        t("settings.notion.destinationChanges", {
          fields: [...new Set(names)].join("、"),
        })
      );
    },
    [
      clearSchema,
      confirmDestinationChange,
      coverSource,
      currentFieldSources,
      destinationForm,
      detectExistingPages,
      input,
      knownProperties,
      lostDefaults,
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
      setFieldSources((current) =>
        current.filter((entry) => entry.propertyId !== propertyId)
      );
      if (!propertyId) {
        setDetectExistingPages(false);
      }
    },
    [input, properties, urlPropertyId]
  );

  const reloadError = getReloadError(stale, saveError);
  const formUnavailable =
    !(resolvedDestination && currentSchema) ||
    schema.status !== "ready" ||
    needsUrlColumn ||
    Boolean(reloadError);
  const valid = !(errors.title || errors.url) && errors.properties.size === 0;

  const submit = useCallback(async () => {
    setSubmitted(true);
    if (saving.current || formUnavailable || !selection || !valid) {
      return;
    }
    saving.current = true;
    setPending(true);
    setSaveError(null);
    const formInput: NotionFormInput = {
      clipAction,
      ...(coverSource && { coverSource }),
      ...(currentFieldSources.length > 0 && {
        fieldSources: currentFieldSources,
      }),
      databaseId: selection.databaseId,
      dataSourceId: selection.dataSourceId,
      defaults: toNotionFormDefaults(input, properties, urlPropertyId),
      defaultUrl: !urlPropertyId && input.url ? input.url : undefined,
      detectExistingPages: Boolean(urlPropertyId && detectExistingPages),
      id: formId,
      schemaVersion: NOTION_FORM_SCHEMA_VERSION,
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
    clipAction,
    coverSource,
    currentFieldSources,
    detectExistingPages,
    form,
    formId,
    formUnavailable,
    input,
    onSaved,
    properties,
    runtime,
    selection,
    urlPropertyId,
    valid,
  ]);

  return {
    changeDestination,
    changeFieldSource,
    changeUrlColumn,
    clipAction,
    coverSource,
    currentDestination,
    currentFieldSources,
    detectExistingPages,
    errors,
    formUnavailable,
    headingId,
    headingRef,
    id,
    input,
    lostDefaults,
    pending,
    properties,
    refresh,
    reloadError,
    resolving,
    saveError,
    schema,
    selection,
    setCoverSource,
    setDetectExistingPages,
    setInputDraft,
    submit,
    submitted,
    urlPropertyId,
    urlSelector,
  };
}

export function NotionFormEditor(
  props: NotionFormEditorProps
): React.JSX.Element {
  const { form, onCancel, onReload, runtime, savedToken } = props;
  const {
    changeDestination,
    changeFieldSource,
    changeUrlColumn,
    clipAction,
    coverSource,
    currentFieldSources,
    currentDestination,
    detectExistingPages,
    errors,
    formUnavailable,
    headingId,
    headingRef,
    id,
    input,
    lostDefaults,
    reloadError,
    pending,
    properties,
    refresh,
    resolving,
    saveError,
    schema,
    selection,
    setCoverSource,
    setDetectExistingPages,
    setInputDraft,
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
      <PaneSubtitle id={headingId} ref={headingRef} tabIndex={-1}>
        {t(form ? "settings.notion.editorEdit" : "settings.notion.newForm")}
      </PaneSubtitle>
      {reloadError ? (
        <Stack spacing="small">
          <NotionErrorNotice error={reloadError} />
          <ButtonRow>
            <Button onClick={onReload} type="button" variant="ghost">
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
            <Button onClick={refresh} type="button" variant="ghost">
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
          fieldSources={currentFieldSources}
          input={input}
          key={selection?.dataSourceId}
          onChange={setInputDraft}
          onCoverChange={setCoverSource}
          onSourceChange={changeFieldSource}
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
      {selection ? (
        <Fieldset legend={t("settings.notion.content")}>
          <Hint>{t("settings.notion.contentPaused")}</Hint>
        </Fieldset>
      ) : null}
      {saveError && !reloadError ? (
        <NotionFormSaveNotice error={saveError} />
      ) : null}
      <ButtonRow className="notion-form-footer">
        {selection ? (
          <Button
            disabled={pending || formUnavailable}
            type="submit"
            variant="primary"
          >
            {t("settings.notion.saveForm")}
          </Button>
        ) : null}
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
            <Button onClick={onRetry} type="button" variant="ghost">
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
