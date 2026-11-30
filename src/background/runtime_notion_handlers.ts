import { Result } from "@praha/byethrow";
import { safeParse } from "valibot";
import {
  createNotionPage,
  getNotionDatabaseSchema,
  listNotionDatabases,
  testNotionConnection,
} from "@/background/notion";
import type {
  NotionAction,
  NotionResponse,
  RuntimeSendResponse,
} from "@/background/runtime_types";
import { storageLocalGetTyped, storageLocalSet } from "@/background/storage";
import {
  type NotionError,
  type NotionForm,
  NotionFormsSchema,
  type NotionRequest,
} from "@/schemas/notion";
import type { LocalStorageData } from "@/storage/types";

type NotionRequestByAction = {
  [Action in NotionAction]: Extract<NotionRequest, { action: Action }>;
};
type RequestFor<TAction extends NotionAction> = NotionRequestByAction[TAction];

type FormMutation = RequestFor<"notionMutateForm">["mutation"];
type NotionResult<T> = Result.Result<T, NotionError>;
const STORAGE_ERROR: NotionError = { kind: "storage" };

async function loadNotionStorage(
  keys: (keyof LocalStorageData)[]
): Promise<NotionResult<Partial<LocalStorageData>>> {
  try {
    return Result.succeed(await storageLocalGetTyped(keys));
  } catch {
    return Result.fail(STORAGE_ERROR);
  }
}

function parseStoredToken(value: unknown): NotionResult<string> {
  if (value === undefined) {
    return Result.fail({ kind: "token-missing" });
  }
  if (typeof value !== "string") {
    return Result.fail(STORAGE_ERROR);
  }
  const token = value.trim();
  return token ? Result.succeed(token) : Result.fail({ kind: "token-missing" });
}

function parseStoredForms(value: unknown): NotionResult<NotionForm[]> {
  if (value === undefined) {
    return Result.succeed([]);
  }
  const parsed = safeParse(NotionFormsSchema, value);
  return parsed.success
    ? Result.succeed(parsed.output)
    : Result.fail(STORAGE_ERROR);
}

async function withToken<T>(
  execute: (token: string) => Promise<NotionResult<T>>
): Promise<NotionResult<T>> {
  const loaded = await loadNotionStorage(["notionApiToken"]);
  if (Result.isFailure(loaded)) {
    return loaded;
  }
  const token = parseStoredToken(loaded.value.notionApiToken);
  return Result.isSuccess(token) ? execute(token.value) : token;
}

async function createPageForForm(
  request: RequestFor<"notionCreatePage">
): Promise<NotionResponse<"notionCreatePage">> {
  const loaded = await loadNotionStorage(["notionApiToken", "notionForms"]);
  if (Result.isFailure(loaded)) {
    return loaded;
  }
  const token = parseStoredToken(loaded.value.notionApiToken);
  if (Result.isFailure(token)) {
    return token;
  }
  const forms = parseStoredForms(loaded.value.notionForms);
  if (Result.isFailure(forms)) {
    return forms;
  }
  const form = forms.value.find(({ id }) => id === request.formId);
  if (form?.revision !== request.revision) {
    return Result.fail({ kind: "stale-form" });
  }
  return createNotionPage(token.value, form, request);
}

function applyFormMutation(
  forms: NotionForm[],
  mutation: FormMutation
): NotionResult<NotionForm[]> {
  if (mutation.operation === "create") {
    if (forms.some((form) => form.id === mutation.form.id)) {
      return Result.fail({ kind: "conflict" });
    }
    return Result.succeed([...forms, { ...mutation.form, revision: 1 }]);
  }
  const { id, revision } =
    mutation.operation === "update"
      ? mutation.form
      : { id: mutation.formId, revision: mutation.revision };
  const index = forms.findIndex((form) => form.id === id);
  if (forms[index]?.revision !== revision) {
    return Result.fail({ kind: "stale-form" });
  }
  if (mutation.operation === "delete") {
    return Result.succeed(forms.filter((_, offset) => offset !== index));
  }
  const nextRevision = revision + 1;
  if (!Number.isSafeInteger(nextRevision)) {
    return Result.fail({ kind: "conflict" });
  }
  return Result.succeed(
    forms.map((form, offset) =>
      offset === index ? { ...mutation.form, revision: nextRevision } : form
    )
  );
}

async function mutateForms(
  mutation: FormMutation
): Promise<NotionResponse<"notionMutateForm">> {
  const loaded = await loadNotionStorage(["notionForms"]);
  if (Result.isFailure(loaded)) {
    return loaded;
  }
  const forms = parseStoredForms(loaded.value.notionForms);
  if (Result.isFailure(forms)) {
    return forms;
  }
  const updated = applyFormMutation(forms.value, mutation);
  if (Result.isFailure(updated)) {
    return updated;
  }
  try {
    await storageLocalSet({ notionForms: updated.value });
    return updated;
  } catch {
    return Result.fail(STORAGE_ERROR);
  }
}

let mutationQueue: Promise<unknown> = Promise.resolve();

function queueFormMutation(
  mutation: FormMutation
): Promise<NotionResponse<"notionMutateForm">> {
  const operation = mutationQueue
    .catch(() => undefined)
    .then(() => mutateForms(mutation));
  mutationQueue = operation;
  return operation;
}

function sendNotionResponse<TAction extends NotionAction>(
  operation: Promise<NotionResponse<TAction>>,
  sendResponse: RuntimeSendResponse,
  fallback: NotionError
): true {
  operation.then(sendResponse, () => sendResponse(Result.fail(fallback)));
  return true;
}

const notionRuntimeHandlers: {
  [Action in NotionAction]: (
    request: RequestFor<Action>,
    sendResponse: RuntimeSendResponse
  ) => true;
} = {
  notionCreatePage: (
    request: RequestFor<"notionCreatePage">,
    sendResponse: RuntimeSendResponse
  ) =>
    sendNotionResponse(createPageForForm(request), sendResponse, {
      kind: "unknown-outcome",
    }),
  notionGetDatabaseSchema: (
    request: RequestFor<"notionGetDatabaseSchema">,
    sendResponse: RuntimeSendResponse
  ) =>
    sendNotionResponse(
      withToken((token) =>
        getNotionDatabaseSchema(token, request, request.includeDatabaseUrl)
      ),
      sendResponse,
      { kind: "network" }
    ),
  notionListDatabases: (
    _request: RequestFor<"notionListDatabases">,
    sendResponse: RuntimeSendResponse
  ) =>
    sendNotionResponse(withToken(listNotionDatabases), sendResponse, {
      kind: "network",
    }),
  notionMutateForm: (
    request: RequestFor<"notionMutateForm">,
    sendResponse: RuntimeSendResponse
  ) =>
    sendNotionResponse(
      queueFormMutation(request.mutation),
      sendResponse,
      STORAGE_ERROR
    ),
  notionTestConnection: (
    _request: RequestFor<"notionTestConnection">,
    sendResponse: RuntimeSendResponse
  ) =>
    sendNotionResponse(withToken(testNotionConnection), sendResponse, {
      kind: "network",
    }),
};

export function isNotionRuntimeAction(action: string): boolean {
  return Object.hasOwn(notionRuntimeHandlers, action);
}

export function dispatchNotionRuntimeRequest<TAction extends NotionAction>(
  request: RequestFor<TAction> & { action: TAction },
  sendResponse: RuntimeSendResponse
): true {
  return notionRuntimeHandlers[request.action](request, sendResponse);
}
