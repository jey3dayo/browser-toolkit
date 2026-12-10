import { Result } from "@praha/byethrow";
import { type Dispatch, type SetStateAction, useCallback } from "react";
import type { ClipView } from "@/popup/panes/notion/notionClipState";
import {
  validateNotionPropertyInput,
  withCreatedOption,
} from "@/popup/panes/notion/notionPropertyValues";
import { sendNotionRequest } from "@/popup/panes/notion/notionRuntime";
import type { PopupRuntime } from "@/popup/runtime";
import type {
  NotionCreatePageInput,
  NotionError,
  NotionProperty,
} from "@/schemas/notion";

export function useNotionClipEdits(
  runtime: PopupRuntime,
  view: ClipView,
  setView: Dispatch<SetStateAction<ClipView>>,
  serial: { current: number },
  busy: { current: boolean }
) {
  const changeInput = useCallback(
    (input: NotionCreatePageInput) => {
      if (busy.current) {
        return;
      }
      setView((current) => {
        if (current.screen !== "editing") {
          return current;
        }
        return {
          ...current,
          draft: { ...current.draft, input },
          fields: current.fields
            ? validateNotionPropertyInput(
                input,
                current.draft.schema.properties,
                true,
                current.draft.form.fieldSettings
              )
            : undefined,
        };
      });
    },
    [busy, setView]
  );

  const createOption = useCallback(
    async (
      property: NotionProperty,
      name: string
    ): Promise<Result.Result<void, NotionError>> => {
      if (view.screen !== "editing") {
        return Result.fail({ kind: "invalid-request" });
      }
      const { form: target } = view.draft;
      const request = serial.current;
      const result = await sendNotionRequest(runtime, {
        action: "notionCreateOption",
        databaseId: target.databaseId,
        dataSourceId: target.dataSourceId,
        name,
        propertyId: property.id,
      });
      if (Result.isFailure(result)) {
        return Result.fail(result.error);
      }
      if (request !== serial.current) {
        return Result.succeed();
      }
      const { optionId, properties } = result.value;
      setView((current) => {
        if (
          current.screen !== "editing" ||
          current.draft.form.id !== target.id
        ) {
          return current;
        }
        const input = withCreatedOption(
          current.draft.input,
          property,
          optionId
        );
        const schema = { ...current.draft.schema, properties };
        return {
          ...current,
          draft: { ...current.draft, input, schema },
          fields: current.fields
            ? validateNotionPropertyInput(
                input,
                properties,
                true,
                current.draft.form.fieldSettings
              )
            : undefined,
        };
      });
      return Result.succeed();
    },
    [runtime, serial, setView, view]
  );

  const dismissExisting = useCallback(() => {
    if (busy.current) {
      return;
    }
    setView((current) =>
      current.screen === "editing" && current.existing
        ? { ...current, error: undefined, existing: undefined }
        : current
    );
  }, [busy, setView]);

  return { changeInput, createOption, dismissExisting };
}
