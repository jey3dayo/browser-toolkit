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
import type { NotionEditSection } from "@/popup/panes";
import {
  acceptsCreatedOption,
  addFieldAssignment,
  type FieldAssignment,
  type FieldFlag,
  fixedSourcesForEmptyRows,
  isRecommendedProperty,
  materializeFieldSettings,
  removeFieldAssignment,
  replaceFieldAssignment,
  sameFieldSettings,
  setFieldFlag,
  splitFieldProperties,
  unassignedRecommendedSources,
} from "@/popup/panes/notion/notionFieldRows";
import {
  discardedAssignments,
  readFormEditorInput,
} from "@/popup/panes/notion/notionFormAssignments";
import {
  type FormBlockRow,
  formBlockErrors,
  formBlockRows,
} from "@/popup/panes/notion/notionFormBlocks";
import {
  initialFormSettings,
  storedFormContent,
} from "@/popup/panes/notion/notionFormContentSettings";
import {
  EMPTY_NOTION_INPUT,
  readNotionPropertyInput,
  sameNotionInput,
  toNotionFormDefaults,
  validateNotionPropertyInput,
  withCreatedOption,
} from "@/popup/panes/notion/notionPropertyValues";
import { sendNotionRequest } from "@/popup/panes/notion/notionRuntime";
import { useNotionDestinations } from "@/popup/panes/notion/useNotionDestinations";
import { useNotionEditorArrival } from "@/popup/panes/notion/useNotionEditorArrival";
import {
  sameDestination,
  useNotionFormSchema,
} from "@/popup/panes/notion/useNotionFormSchema";
import type { PopupRuntime } from "@/popup/runtime";
import type {
  NotionClipAction,
  NotionCreatePageInput,
  NotionDatabaseDestination,
  NotionDatabaseOption,
  NotionError,
  NotionFieldMapping,
  NotionFieldSetting,
  NotionFieldSource,
  NotionForm,
  NotionFormContent,
  NotionFormInput,
  NotionProperty,
} from "@/schemas/notion";
import {
  NOTION_FORM_SCHEMA_VERSION,
  notionFieldSources,
} from "@/schemas/notion";
import { notionDestinationId } from "@/utils/notion_destination";

export type NotionFormEditorProps = {
  form?: NotionForm;
  initialSection?: NotionEditSection;
  knownDestination?: NotionDatabaseOption;
  savedToken: string | null;
  stale: boolean;
  onReload: () => void;
  confirmDestinationChange: (proceed: () => void, description: string) => void;
  onCancel: () => void;
  onDirtyChange: (dirty: boolean) => void;
  onOpenTokenSettings: () => void;
  onSaved: (forms: NotionForm[], focusId: string) => void;
  onTryClip?: () => void;
  runtime: PopupRuntime;
  tryClipDisabled?: boolean;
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
  const [chosen, setChosen] = useState<NotionDatabaseOption | null>(null);
  const displayed = refreshRequested
    ? undefined
    : [chosen, knownDestination].find(
        (known) => known && sameDestination(known, selection)
      );
  const pairs = useMemo(
    () => (selection && !displayed ? [selection] : null),
    [displayed, selection]
  );
  const { loading, options, refresh } = useNotionDestinations(
    runtime,
    pairs,
    savedToken,
    true
  );
  const resolvedDestination =
    displayed ?? (selection && options?.get(notionDestinationId(selection)));
  const refreshName = useCallback(() => {
    setRefreshRequested(true);
    refresh();
  }, [refresh]);
  const keepChosenName = useCallback((option: NotionDatabaseOption) => {
    setChosen(option);
    setRefreshRequested(false);
  }, []);

  return {
    currentDestination:
      resolvedDestination ?? (selection && { ...selection, label: "" }),
    keepChosenName,
    refreshName,
    resolvedDestination,
    resolving: loading,
  };
}

export function useNotionFormEditor({
  confirmDestinationChange,
  form,
  initialSection,
  knownDestination,
  onDirtyChange,
  onSaved,
  runtime,
  savedToken,
  stale,
}: NotionFormEditorProps) {
  const id = useId();
  const headingId = `${id}-heading`;
  const saving = useRef<boolean>(false);
  const [pending, setPending] = useState(false);
  const [formId] = useState(() => form?.id ?? crypto.randomUUID());
  const initial = initialFormSettings(form);
  const [clipAction, setClipAction] = useState<NotionClipAction>(
    initial.clipAction
  );
  const [content, setContent] = useState<NotionFormContent>(initial.content);
  const [blockRows, setBlockRows] = useState<FormBlockRow[]>(() =>
    formBlockRows(form?.content?.blocks)
  );
  const [detectExistingPages, setDetectExistingPages] = useState(
    initial.detectExistingPages
  );
  const [coverSource, setCoverSource] = useState(initial.coverSource);
  const [fieldSources, setFieldSources] = useState<NotionFieldMapping[]>(
    () => form?.fieldSources ?? []
  );
  const [fieldSettings, setFieldSettings] = useState<NotionFieldSetting[]>(
    () => form?.fieldSettings ?? []
  );
  const [submitted, setSubmitted] = useState(false);
  const [submitAttempt, setSubmitAttempt] = useState(0);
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
  const {
    clearSchema,
    knownProperties,
    lastSchema,
    refreshSchema,
    replaceProperties,
    schema,
  } = useNotionFormSchema(runtime, selection, savedToken);
  const {
    currentDestination,
    keepChosenName,
    refreshName,
    resolvedDestination,
    resolving,
  } = useNotionEditorDestination(
    runtime,
    selection,
    savedToken,
    knownDestination
  );
  const { contentRef, headingRef } = useNotionEditorArrival(
    initialSection,
    schema.status,
    resolving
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
  const [dismissedRecommended, setDismissedRecommended] = useState<
    ReadonlySet<string>
  >(new Set());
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
  const unassignedRecommended = useMemo(
    () =>
      form
        ? []
        : unassignedRecommendedSources({
            dismissedIds: dismissedRecommended,
            fieldSources: currentFieldSources,
            properties,
            values: input.values,
          }),
    [currentFieldSources, dismissedRecommended, form, input.values, properties]
  );
  const operatedSources = useMemo(() => {
    if (form) {
      return [];
    }
    const kept = new Set(
      currentFieldSources.map(({ propertyId }) => propertyId)
    );
    const retyped = new Map<string, NotionFieldMapping>();
    for (const { propertyId, source, type } of fieldSources) {
      const property = properties.find(({ id: rowId }) => rowId === propertyId);
      if (
        property &&
        property.type !== type &&
        propertyId !== urlPropertyId &&
        !kept.has(propertyId) &&
        notionFieldSources(property.type).includes("none")
      ) {
        retyped.set(propertyId, {
          propertyId,
          source:
            source === "at-save" &&
            notionFieldSources(property.type).includes("at-save")
              ? "at-save"
              : "none",
          type: property.type,
        });
      }
    }
    return [...retyped.values()];
  }, [currentFieldSources, fieldSources, form, properties, urlPropertyId]);
  const recommendedSources = useMemo(
    () =>
      unassignedRecommended.filter(
        ({ propertyId }) =>
          !operatedSources.some((entry) => entry.propertyId === propertyId)
      ),
    [operatedSources, unassignedRecommended]
  );
  const savedFieldSources = useMemo(
    () => [...currentFieldSources, ...operatedSources],
    [currentFieldSources, operatedSources]
  );
  const rowFieldSources = useMemo(
    () => [...savedFieldSources, ...recommendedSources],
    [recommendedSources, savedFieldSources]
  );
  const { rows: fieldRows, unassigned: unassignedProperties } = useMemo(
    () =>
      splitFieldProperties({
        fieldSettings,
        fieldSources: savedFieldSources,
        listed: recommendedSources,
        properties,
        urlPropertyId,
        values: input.values,
      }),
    [
      fieldSettings,
      input.values,
      properties,
      recommendedSources,
      savedFieldSources,
      urlPropertyId,
    ]
  );
  const latest = useRef({
    fieldRows,
    fieldSources: rowFieldSources,
    input,
    selection,
  });
  useEffect(() => {
    latest.current = {
      fieldRows,
      fieldSources: rowFieldSources,
      input,
      selection,
    };
  }, [fieldRows, input, rowFieldSources, selection]);
  const createOption = useCallback(
    async (
      property: NotionProperty,
      name: string
    ): Promise<Result.Result<void, NotionError>> => {
      if (!selection) {
        return Result.fail({ kind: "invalid-request" });
      }
      const result = await sendNotionRequest(runtime, {
        action: "notionCreateOption",
        databaseId: selection.databaseId,
        dataSourceId: selection.dataSourceId,
        name,
        propertyId: property.id,
      });
      if (Result.isFailure(result)) {
        return Result.fail(result.error);
      }
      if (sameDestination(latest.current.selection, selection)) {
        const { optionId, properties: updated } = result.value;
        replaceProperties(selection, updated);
        if (
          acceptsCreatedOption(
            latest.current.fieldRows,
            latest.current.fieldSources,
            property.id
          )
        ) {
          setInputDraft(
            withCreatedOption(latest.current.input, property, optionId)
          );
        }
      }
      return Result.succeed();
    },
    [replaceProperties, runtime, selection]
  );
  const changeInput = useCallback(
    (next: NotionCreatePageInput) => {
      const pinned = fixedSourcesForEmptyRows(
        fieldRows,
        rowFieldSources,
        next.values
      );
      if (pinned.length > 0) {
        setFieldSources((current) => [
          ...current.filter(
            ({ propertyId }) =>
              !pinned.some((entry) => entry.propertyId === propertyId)
          ),
          ...pinned,
        ]);
      }
      setInputDraft(next);
    },
    [fieldRows, rowFieldSources]
  );
  const rowIds = useMemo(
    () => fieldRows.map(({ id: propertyId }) => propertyId),
    [fieldRows]
  );
  const applyAssignment = useCallback(
    (next: FieldAssignment) => {
      setFieldSources(next.fieldSources);
      setFieldSettings(next.fieldSettings);
      setInputDraft({ ...input, values: next.values });
    },
    [input]
  );
  const currentAssignment = useCallback(
    (): FieldAssignment => ({
      fieldSettings,
      fieldSources,
      values: input.values,
    }),
    [fieldSettings, fieldSources, input.values]
  );
  const changeFieldFlag = useCallback(
    (propertyId: string, flag: FieldFlag, on: boolean) => {
      const listed = recommendedSources.filter(
        (entry) => entry.propertyId === propertyId
      );
      if (listed.length > 0) {
        setFieldSources((current) => [
          ...current.filter((entry) => entry.propertyId !== propertyId),
          ...listed,
        ]);
      }
      setFieldSettings(
        setFieldFlag(rowIds, fieldSettings, propertyId, flag, on)
      );
    },
    [fieldSettings, recommendedSources, rowIds]
  );
  const reorderFields = useCallback(
    (orderedIds: string[], draggedId?: string) => {
      const listed = recommendedSources.filter(
        ({ propertyId }) => propertyId === draggedId
      );
      if (listed.length > 0) {
        setFieldSources((current) => [
          ...current.filter(
            ({ propertyId }) =>
              !listed.some((entry) => entry.propertyId === propertyId)
          ),
          ...listed,
        ]);
      }
      setFieldSettings(materializeFieldSettings(orderedIds, fieldSettings));
    },
    [fieldSettings, recommendedSources]
  );
  const addField = useCallback(
    (property: NotionProperty) =>
      applyAssignment(
        addFieldAssignment(currentAssignment(), rowIds, property)
      ),
    [applyAssignment, currentAssignment, rowIds]
  );
  const dismissRecommended = useCallback(
    (property: NotionProperty) => {
      if (!form && isRecommendedProperty(property)) {
        setDismissedRecommended((current) => new Set(current).add(property.id));
      }
    },
    [form]
  );
  const replaceField = useCallback(
    (from: NotionProperty, to: NotionProperty) => {
      const state = currentAssignment();
      dismissRecommended(from);
      applyAssignment(
        replaceFieldAssignment(
          {
            ...state,
            fieldSources: [
              ...state.fieldSources.filter(
                ({ propertyId }) => propertyId !== from.id
              ),
              ...rowFieldSources.filter(
                ({ propertyId }) => propertyId === from.id
              ),
            ],
          },
          rowIds,
          from,
          to
        )
      );
    },
    [
      applyAssignment,
      currentAssignment,
      dismissRecommended,
      rowFieldSources,
      rowIds,
    ]
  );
  const removeField = useCallback(
    (property: NotionProperty) => {
      dismissRecommended(property);
      applyAssignment(removeFieldAssignment(currentAssignment(), property.id));
    },
    [applyAssignment, currentAssignment, dismissRecommended]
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
  const blockErrors = useMemo(() => formBlockErrors(blockRows), [blockRows]);
  const editedContent = useMemo(
    () =>
      storedFormContent({
        ...content,
        blocks: blockRows.map(({ block }) => block),
      }),
    [blockRows, content]
  );
  const dirty =
    !sameDestination(selection, form ?? null) ||
    detectExistingPages !== initial.detectExistingPages ||
    clipAction !== initial.clipAction ||
    JSON.stringify(editedContent) !==
      JSON.stringify(storedFormContent(initial.content)) ||
    selectedUrlId !== initialUrlId ||
    coverSource !== initial.coverSource ||
    JSON.stringify(fieldSources) !== JSON.stringify(form?.fieldSources ?? []) ||
    !sameFieldSettings(fieldRows, fieldSettings, form?.fieldSettings ?? []) ||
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
        keepChosenName(next);
        setSelection({
          databaseId: next.databaseId,
          dataSourceId: next.dataSourceId,
        });
        clearSchema();
        setSelectedUrlId(undefined);
        setDismissedRecommended(new Set());
        if (form) {
          setDetectExistingPages(false);
          setCoverSource(undefined);
        }
        setInputDraft(EMPTY_NOTION_INPUT);
        setFieldSources([]);
        setFieldSettings([]);
        setSubmitted(false);
        setSaveError((error) => getReloadError(false, error));
      };
      const names = selection
        ? [
            ...discardedAssignments({
              detectExistingPages: Boolean(
                form && urlPropertyId && detectExistingPages
              ),
              input,
              knownProperties,
              lostDefaults,
              mappedUrl: selectedUrlId || urlPropertyId,
              properties,
              storedDefaults: destinationForm?.defaults ?? [],
              urlPropertyId,
            }),
            ...savedFieldSources
              .map(
                ({ propertyId }) =>
                  properties.find(
                    ({ id: currentId }) => currentId === propertyId
                  )?.name
              )
              .filter(Boolean),
            ...(form && coverSource ? [t("notionPane.cover")] : []),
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
      destinationForm,
      detectExistingPages,
      form,
      input,
      keepChosenName,
      knownProperties,
      lostDefaults,
      properties,
      savedFieldSources,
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
      if (!propertyId && form) {
        setDetectExistingPages(false);
      }
    },
    [form, input, properties, urlPropertyId]
  );

  const reloadError = getReloadError(stale, saveError);
  const formUnavailable =
    !(resolvedDestination && currentSchema) ||
    schema.status !== "ready" ||
    needsUrlColumn ||
    Boolean(reloadError);
  const valid =
    !(errors.title || errors.url) &&
    errors.properties.size === 0 &&
    blockErrors.size === 0;

  const submit = useCallback(async () => {
    setSubmitted(true);
    setSubmitAttempt((attempt) => attempt + 1);
    if (saving.current || formUnavailable || !selection || !valid) {
      return;
    }
    saving.current = true;
    setPending(true);
    setSaveError(null);
    const defaults = toNotionFormDefaults(input, properties, urlPropertyId);
    const assignedIds = new Set(
      [...savedFieldSources, ...defaults]
        .filter(({ type }) => type !== "title")
        .map(({ propertyId }) => propertyId)
    );
    const keptFieldSettings = fieldSettings.filter(
      ({ propertyId }) =>
        propertyId !== urlPropertyId && assignedIds.has(propertyId)
    );
    const formInput: NotionFormInput = {
      clipAction,
      ...(editedContent && { content: editedContent }),
      ...(coverSource && { coverSource }),
      ...(keptFieldSettings.length > 0 && {
        fieldSettings: keptFieldSettings,
      }),
      ...(savedFieldSources.length > 0 && {
        fieldSources: savedFieldSources,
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
    detectExistingPages,
    editedContent,
    fieldSettings,
    form,
    formId,
    formUnavailable,
    input,
    onSaved,
    properties,
    runtime,
    savedFieldSources,
    selection,
    urlPropertyId,
    valid,
  ]);

  return {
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
    pending,
    properties,
    refresh,
    reloadError,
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
  };
}
