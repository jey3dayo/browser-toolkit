import { Result } from "@praha/byethrow";
import { useCallback, useEffect, useRef } from "react";
import { acceptsCreatedOption } from "@/popup/panes/notion/notionFieldRows";
import { withCreatedOption } from "@/popup/panes/notion/notionPropertyValues";
import { sendNotionRequest } from "@/popup/panes/notion/notionRuntime";
import { sameDestination } from "@/popup/panes/notion/useNotionFormSchema";
import type { PopupRuntime } from "@/popup/runtime";
import type {
  NotionCreatePageInput,
  NotionDatabaseDestination,
  NotionError,
  NotionFieldMapping,
  NotionProperty,
} from "@/schemas/notion";

export function useNotionCreateOption({
  fieldRows,
  input,
  replaceProperties,
  rowFieldSources,
  runtime,
  selection,
  setInputDraft,
}: {
  fieldRows: NotionProperty[];
  input: NotionCreatePageInput;
  replaceProperties: (
    destination: NotionDatabaseDestination,
    properties: NotionProperty[]
  ) => void;
  rowFieldSources: NotionFieldMapping[];
  runtime: PopupRuntime;
  selection: NotionDatabaseDestination | null;
  setInputDraft: (next: NotionCreatePageInput) => void;
}) {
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
  return useCallback(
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
    [replaceProperties, runtime, selection, setInputDraft]
  );
}
