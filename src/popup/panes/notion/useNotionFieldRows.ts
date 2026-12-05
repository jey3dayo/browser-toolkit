import { useMemo } from "react";
import {
  splitFieldProperties,
  unassignedRecommendedSources,
} from "@/popup/panes/notion/notionFieldRows";
import { retypedFieldSources } from "@/popup/panes/notion/notionFormEditorState";
import type {
  NotionCreatePageInput,
  NotionFieldMapping,
  NotionFieldSetting,
  NotionForm,
  NotionProperty,
} from "@/schemas/notion";

export function useNotionFieldRows({
  currentFieldSources,
  dismissedRecommended,
  fieldSettings,
  fieldSources,
  form,
  input,
  properties,
  urlPropertyId,
}: {
  currentFieldSources: NotionFieldMapping[];
  dismissedRecommended: ReadonlySet<string>;
  fieldSettings: NotionFieldSetting[];
  fieldSources: NotionFieldMapping[];
  form: NotionForm | undefined;
  input: NotionCreatePageInput;
  properties: NotionProperty[];
  urlPropertyId: string | undefined;
}) {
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
  const operatedSources = useMemo(
    () =>
      form
        ? []
        : retypedFieldSources({
            currentFieldSources,
            fieldSources,
            properties,
            urlPropertyId,
          }),
    [currentFieldSources, fieldSources, form, properties, urlPropertyId]
  );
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

  return {
    fieldRows,
    recommendedSources,
    rowFieldSources,
    savedFieldSources,
    unassignedProperties,
  };
}
