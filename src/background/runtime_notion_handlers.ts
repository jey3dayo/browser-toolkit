import { Result } from "@praha/byethrow";
import { safeParse } from "valibot";
import {
  appendNotionContent,
  createNotionOption,
  createNotionPage,
  getNotionDatabaseSchema,
  listNotionDatabases,
  resolveNotionDestinations,
  testNotionConnection,
} from "@/background/notion";
import {
  cacheDestinations,
  destinationCacheKey,
  readCachedDestinations,
} from "@/background/notion_destination_cache";
import { notionDigest } from "@/background/notion_digest";
import type {
  NotionAction,
  NotionResponse,
  RuntimeSendResponse,
} from "@/background/runtime_types";
import { storageLocalGetTyped, storageLocalSet } from "@/background/storage";
import {
  MigratingNotionFormsSchema,
  type NotionDatabaseDestination,
  type NotionError,
  type NotionForm,
  NotionFormsSchema,
  type NotionRequest,
} from "@/schemas/notion";
import type { LocalStorageData } from "@/storage/types";
import { debugLog } from "@/utils/debug_log";
import { toErrorMessage } from "@/utils/errors";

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

async function readStoredForms(): Promise<
  NotionResult<{ forms: NotionForm[]; migrated: boolean }>
> {
  const loaded = await loadNotionStorage(["notionForms"]);
  if (Result.isFailure(loaded)) {
    return loaded;
  }
  const value =
    loaded.value.notionForms === undefined ? [] : loaded.value.notionForms;
  const current = safeParse(NotionFormsSchema, value);
  if (current.success) {
    return Result.succeed({ forms: current.output, migrated: false });
  }
  const migrated = safeParse(MigratingNotionFormsSchema, value);
  return migrated.success
    ? Result.succeed({ forms: migrated.output, migrated: true })
    : Result.fail(STORAGE_ERROR);
}

async function persistForms(
  forms: NotionForm[]
): Promise<NotionResult<NotionForm[]>> {
  try {
    await storageLocalSet({ notionForms: forms });
    return Result.succeed(forms);
  } catch {
    return Result.fail(STORAGE_ERROR);
  }
}

async function readForms(): Promise<NotionResult<NotionForm[]>> {
  const stored = await readStoredForms();
  if (Result.isFailure(stored)) {
    return stored;
  }
  const { forms, migrated } = stored.value;
  return migrated ? persistForms(forms) : Result.succeed(forms);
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

function notionConnectionId(
  token: string,
  { databaseId, dataSourceId }: NotionDatabaseDestination
): Promise<string> {
  return notionDigest(["notion-destination", token, databaseId, dataSourceId]);
}

async function resolveDestinationsForConnection(
  token: string,
  { destinations, refresh }: RequestFor<"notionResolveDestinations">
): Promise<NotionResponse<"notionResolveDestinations">> {
  const cacheKey = await destinationCacheKey(token, destinations);
  const cached = refresh ? undefined : await readCachedDestinations(cacheKey);
  if (cached) {
    return Result.succeed(cached);
  }
  const resolved = await resolveNotionDestinations(token, destinations);
  if (Result.isFailure(resolved)) {
    return resolved;
  }
  const options = await Promise.all(
    resolved.value.options.map(async (option) => ({
      ...option,
      connectionId: await notionConnectionId(token, option),
    }))
  );
  if (!resolved.value.incomplete) {
    await cacheDestinations(cacheKey, options);
  }
  return Result.succeed(options);
}

async function createPageForForm(
  request: RequestFor<"notionCreatePage">
): Promise<NotionResponse<"notionCreatePage">> {
  const forms = await queueFormOperation(readForms);
  if (Result.isFailure(forms)) {
    return forms;
  }
  const form = forms.value.find(({ id }) => id === request.formId);
  if (form?.revision !== request.revision) {
    return Result.fail({ kind: "stale-form" });
  }
  return withToken(async (token) => {
    if (request.connectionId !== (await notionConnectionId(token, form))) {
      return Result.fail({ kind: "stale-connection" });
    }
    const created = await createNotionPage(
      token,
      form,
      request,
      request.allowDuplicate
    );
    if (Result.isFailure(created) || "existing" in created.value) {
      return created;
    }
    await rememberLastForm(form.id);
    const { blocks = [] } = request;
    if (blocks.length === 0) {
      return created;
    }
    const content = await appendNotionContent(
      token,
      created.value.pageId,
      blocks
    );
    return Result.succeed({ ...created.value, content });
  });
}

async function rememberLastForm(formId: string): Promise<void> {
  try {
    await storageLocalSet({ notionLastFormId: formId });
  } catch (error) {
    await debugLog(
      "notion",
      "last form was not recorded",
      { message: toErrorMessage(error, "storage") },
      "warn"
    );
  }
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
  const stored = await readStoredForms();
  if (Result.isFailure(stored)) {
    return stored;
  }
  const updated = applyFormMutation(stored.value.forms, mutation);
  return Result.isSuccess(updated) ? persistForms(updated.value) : updated;
}

let mutationQueue: Promise<unknown> = Promise.resolve();

function queueFormOperation<T>(execute: () => Promise<T>): Promise<T> {
  const operation = mutationQueue.then(execute, execute);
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
  notionCreateOption: (
    request: RequestFor<"notionCreateOption">,
    sendResponse: RuntimeSendResponse
  ) =>
    sendNotionResponse(
      withToken((token) =>
        createNotionOption(token, request, request.propertyId, request.name)
      ),
      sendResponse,
      { kind: "network" }
    ),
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
      queueFormOperation(() => mutateForms(request.mutation)),
      sendResponse,
      STORAGE_ERROR
    ),
  notionReadForms: (_request, sendResponse) =>
    sendNotionResponse(
      queueFormOperation(readForms),
      sendResponse,
      STORAGE_ERROR
    ),
  notionResolveDestinations: (request, sendResponse) =>
    sendNotionResponse(
      withToken((token) => resolveDestinationsForConnection(token, request)),
      sendResponse,
      { kind: "network" }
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
