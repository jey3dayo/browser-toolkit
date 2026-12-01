import { Result } from "@praha/byethrow";
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { t } from "@/i18n";
import {
  discardedAssignments,
  readFormEditorInput,
} from "@/popup/panes/notion/notionFormAssignments";
import {
  EMPTY_NOTION_INPUT,
  readNotionPropertyInput,
  sameNotionInput,
  toNotionFormDefaults,
  validateNotionPropertyInput,
} from "@/popup/panes/notion/notionPropertyValues";
import { sendNotionRequest } from "@/popup/panes/notion/notionRuntime";
import { useNotionDestinations } from "@/popup/panes/notion/useNotionDestinations";
import {
  sameDestination,
  useNotionFormSchema,
} from "@/popup/panes/notion/useNotionFormSchema";
import type { PopupRuntime } from "@/popup/runtime";
import type {
  NotionCreatePageInput,
  NotionDatabaseDestination,
  NotionDatabaseOption,
  NotionError,
  NotionFieldMapping,
  NotionFieldSetting,
  NotionFieldSource,
  NotionForm,
  NotionFormInput,
  NotionProperty,
} from "@/schemas/notion";
import { NOTION_FORM_SCHEMA_VERSION } from "@/schemas/notion";
import { notionDestinationId } from "@/utils/notion_destination";

export type NotionFormEditorProps = {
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

export function useNotionFormEditor({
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
  const [fieldSettings, setFieldSettings] = useState<NotionFieldSetting[]>(
    () => form?.fieldSettings ?? []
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
        setFieldSettings([]);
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
    const defaults = toNotionFormDefaults(input, properties, urlPropertyId);
    const assignedIds = new Set(
      [...currentFieldSources, ...defaults]
        .filter(({ type }) => type !== "title")
        .map(({ propertyId }) => propertyId)
    );
    const keptFieldSettings = fieldSettings.filter(
      ({ propertyId }) =>
        propertyId !== urlPropertyId && assignedIds.has(propertyId)
    );
    const formInput: NotionFormInput = {
      clipAction,
      ...(coverSource && { coverSource }),
      ...(keptFieldSettings.length > 0 && {
        fieldSettings: keptFieldSettings,
      }),
      ...(currentFieldSources.length > 0 && {
        fieldSources: currentFieldSources,
      }),
      databaseId: selection.databaseId,
      dataSourceId: selection.dataSourceId,
      defaults,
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
    fieldSettings,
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
