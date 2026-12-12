import { Result } from "@praha/byethrow";
import type { BaseIssue, BaseSchema } from "valibot";
import type {
  NotionAction,
  NotionRequest,
  NotionResponse,
  NotionSuccessByAction,
  PopupRuntime,
} from "@/popup/runtime";
import {
  NOTION_PROTOCOL_VERSION,
  NotionCreateOptionSuccessSchema,
  NotionCreatePageResultSchema,
  NotionErrorSchema,
  NotionFormsSchema,
  NotionGetDatabaseSchemaSuccessSchema,
  NotionListDatabasesSuccessSchema,
  NotionOverwritePageSuccessSchema,
  NotionResolvedDestinationsSchema,
  NotionTestConnectionSuccessSchema,
} from "@/schemas/notion";
import { isResultType } from "@/schemas/result";

const successSchemas: {
  [Action in NotionAction]: BaseSchema<
    unknown,
    NotionSuccessByAction[Action],
    BaseIssue<unknown>
  >;
} = {
  notionCreateOption: NotionCreateOptionSuccessSchema,
  notionCreatePage: NotionCreatePageResultSchema,
  notionGetDatabaseSchema: NotionGetDatabaseSchemaSuccessSchema,
  notionListDatabases: NotionListDatabasesSuccessSchema,
  notionMutateForm: NotionFormsSchema,
  notionOverwritePage: NotionOverwritePageSuccessSchema,
  notionReadForms: NotionFormsSchema,
  notionResolveDestinations: NotionResolvedDestinationsSchema,
  notionTestConnection: NotionTestConnectionSuccessSchema,
};

type NotionTransport = Pick<PopupRuntime, "sendMessageToBackground">;

type NotionPayload<T extends NotionRequest = NotionRequest> =
  T extends NotionRequest ? Omit<T, "version"> : never;

export async function sendNotionRequest<TRequest extends NotionPayload>(
  runtime: NotionTransport,
  request: TRequest
): Promise<NotionResponse<TRequest["action"]>> {
  const action: TRequest["action"] = request.action;
  const isPageWrite =
    action === "notionCreatePage" || action === "notionOverwritePage";
  try {
    const response = await runtime.sendMessageToBackground<
      TRequest & { version: typeof NOTION_PROTOCOL_VERSION },
      unknown
    >({ ...request, version: NOTION_PROTOCOL_VERSION });
    if (Result.isFailure(response)) {
      return Result.fail({
        kind: isPageWrite ? "unknown-outcome" : "network",
      });
    }
    if (
      isResultType(response.value, successSchemas[action], NotionErrorSchema)
    ) {
      return response.value;
    }
    return Result.fail({
      kind: isPageWrite ? "unknown-outcome" : "invalid-response",
    });
  } catch {
    return Result.fail({
      kind: isPageWrite ? "unknown-outcome" : "network",
    });
  }
}
