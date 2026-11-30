import { Result } from "@praha/byethrow";
import { is } from "valibot";
import type { PaneSurface } from "@/popup/panes";
import {
  readNotionPropertyInput,
  validateNotionPropertyInput,
} from "@/popup/panes/notion/notionPropertyValues";
import { sendNotionRequest } from "@/popup/panes/notion/notionRuntime";
import type { NotionResponse, PopupRuntime } from "@/popup/runtime";
import {
  type NotionCreatePageInput,
  type NotionDatabaseSchema,
  type NotionForm,
  NotionWebUrlSchema,
} from "@/schemas/notion";

export type NotionTabInput = {
  title?: string;
  url?: string;
  hint?: "fallback" | "readFailed" | "unsupported";
};

export type NotionClipDraft = {
  form: NotionForm;
  schema: NotionDatabaseSchema;
  input: NotionCreatePageInput;
  tab: NotionTabInput;
  needsReview?: boolean;
};

export async function readNotionTab(
  runtime: PopupRuntime,
  surface: PaneSurface
): Promise<NotionTabInput> {
  try {
    const result =
      surface === "popup"
        ? await runtime.getActiveTab({ fallbackToWebTab: false })
        : await runtime.getActiveTab();
    if (Result.isFailure(result)) {
      return { hint: "readFailed" };
    }
    const { url, title } = result.value ?? {};
    if (!is(NotionWebUrlSchema, url)) {
      return { hint: "unsupported" };
    }
    return {
      hint: surface === "options" ? "fallback" : undefined,
      title: title?.trim() || undefined,
      url,
    };
  } catch {
    return { hint: "readFailed" };
  }
}

export async function readNotionClipSchema(
  runtime: PopupRuntime,
  { databaseId, dataSourceId }: NotionForm
): Promise<NotionResponse<"notionGetDatabaseSchema">> {
  const result = await sendNotionRequest(runtime, {
    action: "notionGetDatabaseSchema",
    databaseId,
    dataSourceId,
    includeDatabaseUrl: true,
  });
  if (
    Result.isSuccess(result) &&
    (result.value.databaseId !== databaseId ||
      result.value.dataSourceId !== dataSourceId)
  ) {
    return Result.fail({ kind: "invalid-response" });
  }
  return result;
}

export function createNotionClipDraft(
  form: NotionForm,
  schema: NotionDatabaseSchema,
  tab: NotionTabInput
): NotionClipDraft {
  const { input, needsReview } = readNotionPropertyInput(
    form.defaults,
    schema.properties,
    form.urlPropertyId,
    form.defaultUrl
  );
  return {
    form,
    input: {
      ...input,
      title: tab.title ?? input.title,
      url: tab.url ?? input.url,
    },
    needsReview,
    schema,
    tab,
  };
}

export function updateNotionClipSchema(
  draft: NotionClipDraft,
  form: NotionForm,
  schema: NotionDatabaseSchema
): NotionClipDraft {
  const { input: kept } = readNotionPropertyInput(
    draft.input.values,
    schema.properties,
    form.urlPropertyId
  );
  const input = { ...draft.input, values: kept.values };
  const { properties: errors } = validateNotionPropertyInput(
    input,
    schema.properties,
    true
  );
  return {
    ...draft,
    form,
    input: {
      ...input,
      values: kept.values.filter(({ propertyId }) => !errors.has(propertyId)),
    },
    needsReview: true,
    schema,
  };
}

export function canUseNotionUrlColumn({
  form,
  schema,
}: NotionClipDraft): boolean {
  return (
    !form.urlPropertyId ||
    schema.properties.some(
      (property) =>
        property.id === form.urlPropertyId && property.type === "url"
    )
  );
}
