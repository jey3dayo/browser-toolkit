import {
  type Dispatch,
  type SetStateAction,
  useCallback,
  useMemo,
} from "react";
import {
  addFieldAssignment,
  type FieldAssignment,
  type FieldFlag,
  fixedSourcesForEmptyRows,
  isRecommendedProperty,
  keepDormantFieldSetting,
  materializeFieldSettings,
  removeFieldAssignment,
  replaceFieldAssignment,
  setFieldFlag,
} from "@/popup/panes/notion/notionFieldRows";
import type {
  NotionCreatePageInput,
  NotionFieldMapping,
  NotionFieldSetting,
  NotionFieldSource,
  NotionForm,
  NotionProperty,
} from "@/schemas/notion";

export function useNotionFieldOperations({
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
}: {
  fieldRows: NotionProperty[];
  fieldSettings: NotionFieldSetting[];
  fieldSources: NotionFieldMapping[];
  form: NotionForm | undefined;
  input: NotionCreatePageInput;
  recommendedSources: NotionFieldMapping[];
  rowFieldSources: NotionFieldMapping[];
  setDismissedRecommended: Dispatch<SetStateAction<ReadonlySet<string>>>;
  setFieldSettings: Dispatch<SetStateAction<NotionFieldSetting[]>>;
  setFieldSources: Dispatch<SetStateAction<NotionFieldMapping[]>>;
  setInputDraft: Dispatch<SetStateAction<NotionCreatePageInput | null>>;
  urlPropertyId: string | undefined;
}) {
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
    [fieldRows, rowFieldSources, setFieldSources, setInputDraft]
  );
  const rowIds = useMemo(
    () => fieldRows.map(({ id: propertyId }) => propertyId),
    [fieldRows]
  );
  const applyAssignment = useCallback(
    (next: FieldAssignment) => {
      setFieldSources(next.fieldSources);
      setFieldSettings(
        keepDormantFieldSetting(
          next.fieldSettings,
          fieldSettings,
          urlPropertyId
        )
      );
      setInputDraft({ ...input, values: next.values });
    },
    [
      fieldSettings,
      input,
      setFieldSettings,
      setFieldSources,
      setInputDraft,
      urlPropertyId,
    ]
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
        keepDormantFieldSetting(
          setFieldFlag(rowIds, fieldSettings, propertyId, flag, on),
          fieldSettings,
          urlPropertyId
        )
      );
    },
    [
      fieldSettings,
      recommendedSources,
      rowIds,
      setFieldSettings,
      setFieldSources,
      urlPropertyId,
    ]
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
      setFieldSettings(
        keepDormantFieldSetting(
          materializeFieldSettings(orderedIds, fieldSettings),
          fieldSettings,
          urlPropertyId
        )
      );
    },
    [
      fieldSettings,
      recommendedSources,
      setFieldSettings,
      setFieldSources,
      urlPropertyId,
    ]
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
    [form, setDismissedRecommended]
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
    [input, setFieldSources, setInputDraft]
  );

  return {
    addField,
    changeFieldFlag,
    changeFieldSource,
    changeInput,
    removeField,
    reorderFields,
    replaceField,
  };
}
