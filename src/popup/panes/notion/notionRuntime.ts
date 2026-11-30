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
  NotionCreatePageSuccessSchema,
  NotionErrorSchema,
  NotionGetDatabaseSchemaSuccessSchema,
  NotionListDatabasesSuccessSchema,
  NotionMutateFormSuccessSchema,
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
  notionCreatePage: NotionCreatePageSuccessSchema,
  notionGetDatabaseSchema: NotionGetDatabaseSchemaSuccessSchema,
  notionListDatabases: NotionListDatabasesSuccessSchema,
  notionMutateForm: NotionMutateFormSuccessSchema,
  notionTestConnection: NotionTestConnectionSuccessSchema,
};

type NotionTransport = Pick<PopupRuntime, "sendMessageToBackground">;

export async function sendNotionRequest<TRequest extends NotionRequest>(
  runtime: NotionTransport,
  request: TRequest
): Promise<NotionResponse<TRequest["action"]>> {
  const action: TRequest["action"] = request.action;
  const isPageCreation = action === "notionCreatePage";
  try {
    const response = await runtime.sendMessageToBackground<TRequest, unknown>(
      request
    );
    if (Result.isFailure(response)) {
      return Result.fail({
        kind: isPageCreation ? "unknown-outcome" : "network",
      });
    }
    if (
      isResultType(response.value, successSchemas[action], NotionErrorSchema)
    ) {
      return response.value;
    }
    return Result.fail({
      kind: isPageCreation ? "unknown-outcome" : "invalid-response",
    });
  } catch {
    return Result.fail({
      kind: isPageCreation ? "unknown-outcome" : "network",
    });
  }
}
