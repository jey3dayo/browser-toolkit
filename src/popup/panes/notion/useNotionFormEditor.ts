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
import { sameFieldSettings } from "@/popup/panes/notion/notionFieldRows";
import { readFormEditorInput } from "@/popup/panes/notion/notionFormAssignments";
import {
  type FormBlockRow,
  formBlockErrors,
  formBlockRows,
} from "@/popup/panes/notion/notionFormBlocks";
import {
  initialFormSettings,
  storedFormContent,
} from "@/popup/panes/notion/notionFormContentSettings";
import { buildNotionFormInput } from "@/popup/panes/notion/notionFormEditorSave";
import {
  destinationChangeNames,
  getReloadError,
} from "@/popup/panes/notion/notionFormEditorState";
import {
  EMPTY_NOTION_INPUT,
  readNotionPropertyInput,
  sameNotionInput,
  toNotionFormDefaults,
  validateNotionPropertyInput,
} from "@/popup/panes/notion/notionPropertyValues";
import { sendNotionRequest } from "@/popup/panes/notion/notionRuntime";
import { useNotionCreateOption } from "@/popup/panes/notion/useNotionCreateOption";
import { useNotionEditorArrival } from "@/popup/panes/notion/useNotionEditorArrival";
import { useNotionEditorDestination } from "@/popup/panes/notion/useNotionEditorDestination";
import { useNotionFieldOperations } from "@/popup/panes/notion/useNotionFieldOperations";
import { useNotionFieldRows } from "@/popup/panes/notion/useNotionFieldRows";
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
  NotionForm,
  NotionFormContent,
  NotionPropertyValue,
} from "@/schemas/notion";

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
  const [parkedValue, setParkedValue] = useState<NotionPropertyValue | null>(
    null
  );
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
  const {
    fieldRows,
    recommendedSources,
    rowFieldSources,
    savedFieldSources,
    unassignedProperties,
  } = useNotionFieldRows({
    currentFieldSources,
    dismissedRecommended,
    fieldSettings,
    fieldSources,
    form,
    input,
    properties,
    urlPropertyId,
  });
  const createOption = useNotionCreateOption({
    fieldRows,
    input,
    replaceProperties,
    rowFieldSources,
    runtime,
    selection,
    setInputDraft,
  });
  const {
    addField,
    changeFieldFlag,
    changeFieldSource,
    changeInput,
    removeField,
    reorderFields,
    replaceField,
  } = useNotionFieldOperations({
    fieldRows,
    fieldSettings,
    fieldSources,
    form,
    input,
    recommendedSources,
    rowFieldSources,
    setDismissedRecommended,
    setFieldSettings,
    setFieldSources,
    setInputDraft,
    urlPropertyId,
  });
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
        setParkedValue(null);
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
      const names = destinationChangeNames({
        coverSource,
        destinationForm,
        detectExistingPages,
        form,
        input,
        knownProperties,
        lostDefaults,
        properties,
        savedFieldSources,
        selectedUrlId,
        selection,
        urlPropertyId,
      });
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
      setSelectedUrlId(propertyId || null);
      if (!propertyId && form) {
        setDetectExistingPages(false);
      }
      if (propertyId === (urlPropertyId ?? "")) {
        return;
      }
      if (propertyId) {
        setDetectExistingPages(true);
      }
      const restored =
        parkedValue && parkedValue.propertyId === urlPropertyId
          ? [parkedValue]
          : [];
      const defaults = toNotionFormDefaults(
        { ...input, values: [...input.values, ...restored] },
        properties,
        restored.length > 0 ? undefined : urlPropertyId
      );
      const parked = defaults.find(
        (entry) => entry.propertyId === propertyId && entry.type === "url"
      );
      const { input: next } = readNotionPropertyInput(
        defaults.filter((entry) => entry !== parked),
        properties,
        propertyId || undefined
      );
      const leavingMapping = fieldSources.find(
        (entry) =>
          entry.propertyId === urlPropertyId && entry.source !== "fixed"
      );
      setParkedValue(parked ?? null);
      setInputDraft({
        ...next,
        url: input.url,
        values: next.values.filter(
          (entry) => entry.propertyId !== leavingMapping?.propertyId
        ),
      });
    },
    [fieldSources, form, input, parkedValue, properties, urlPropertyId]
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
    const formInput = buildNotionFormInput({
      clipAction,
      coverSource,
      detectExistingPages,
      editedContent,
      fieldSettings,
      formId,
      input,
      properties,
      savedFieldSources,
      selection,
      urlPropertyId,
    });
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
