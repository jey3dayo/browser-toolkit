import { Result } from "@praha/byethrow";
import { safeParse } from "valibot";
import {
  appendNotionContent,
  createNotionOption,
  createNotionPage,
  overwriteNotionPage,
  testNotionConnection,
} from "@/background/notion";
import {
  forgetLostNotionDestination,
  forgetNotionConnection,
  rememberNotionSchema,
} from "@/background/notion_cache";
import {
  notionConnectionId,
  readNotionDatabaseList,
  readNotionDatabaseSchema,
  readNotionDestinations,
} from "@/background/notion_cached_reads";
import type {
  NotionAction,
  NotionResponse,
  RuntimeSendResponse,
} from "@/background/runtime_types";
import { storageLocalGetTyped, storageLocalSet } from "@/background/storage";
import {
  MigratingNotionFormsSchema,
  type NotionError,
  type NotionForm,
  NotionFormsSchema,
  type NotionRequest,
  type NotionSiteForm,
  NotionSiteFormSchema,
  NotionSiteFormsSchema,
} from "@/schemas/notion";
import type { LocalStorageData } from "@/storage/types";
import { debugLog } from "@/utils/debug_log";
import { toErrorMessage } from "@/utils/errors";
import {
  notionSiteHost,
  recordNotionSiteForm,
} from "@/utils/notion_site_forms";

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
  if (Result.isFailure(token)) {
    return token;
  }
  const result = await execute(token.value);
  if (Result.isFailure(result) && result.error.kind === "unauthorized") {
    await forgetNotionConnection(token.value);
  }
  return result;
}

async function createOptionForDestination(
  token: string,
  request: RequestFor<"notionCreateOption">
): Promise<NotionResponse<"notionCreateOption">> {
  const created = await createNotionOption(
    token,
    request,
    request.propertyId,
    request.name
  );
  if (Result.isSuccess(created)) {
    await rememberNotionSchema(token, request, created.value.properties);
  } else {
    await forgetLostNotionDestination(token, request, created.error);
  }
  return created;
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
    if (Result.isFailure(created)) {
      await forgetLostNotionDestination(token, form, created.error);
      return created;
    }
    if ("existing" in created.value) {
      return created;
    }
    await rememberLastForm(form.id);
    const { blocks = [] } = request;
    if (blocks.length === 0) {
      await rememberSiteForm(form.id, request.sourceUrl);
      return created;
    }
    const content = await appendNotionContent(
      token,
      created.value.pageId,
      blocks
    );
    if (!content.error) {
      await rememberSiteForm(form.id, request.sourceUrl);
    }
    return Result.succeed({ ...created.value, content });
  });
}

async function overwritePageForForm(
  request: RequestFor<"notionOverwritePage">
): Promise<NotionResponse<"notionOverwritePage">> {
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
    const overwritten = await overwriteNotionPage(
      token,
      form,
      request,
      request.pageId
    );
    if (Result.isFailure(overwritten)) {
      await forgetLostNotionDestination(token, form, overwritten.error);
      return overwritten;
    }
    await rememberLastForm(form.id);
    await rememberSiteForm(form.id, request.sourceUrl);
    return overwritten;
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

let siteFormWrites: Promise<unknown> = Promise.resolve();

async function writeSiteForm(entry: NotionSiteForm): Promise<void> {
  const { notionSiteForms } = await storageLocalGetTyped(["notionSiteForms"]);
  const stored = safeParse(NotionSiteFormsSchema, notionSiteForms ?? []);
  await storageLocalSet({
    notionSiteForms: recordNotionSiteForm(
      stored.success ? stored.output : [],
      entry
    ),
  });
}

function rememberSiteForm(
  formId: string,
  sourceUrl: string | undefined
): Promise<void> {
  const entry = safeParse(NotionSiteFormSchema, {
    formId,
    host: notionSiteHost(sourceUrl),
    usedAt: Date.now(),
  });
  if (!entry.success) {
    return Promise.resolve();
  }
  const write = siteFormWrites.then(() => writeSiteForm(entry.output));
  siteFormWrites = write.catch(() => undefined);
  return write.catch((error: unknown) =>
    debugLog(
      "notion",
      "site form was not recorded",
      { name: error instanceof Error ? error.name : "unknown" },
      "warn"
    )
  );
}

function reorderForms(
  forms: NotionForm[],
  formIds: string[]
): NotionResult<NotionForm[]> {
  const stored = new Map(forms.map((form) => [form.id, form]));
  const reordered = [...new Set(formIds)].flatMap((id) => {
    const form = stored.get(id);
    return form ? [form] : [];
  });
  return formIds.length === forms.length && reordered.length === forms.length
    ? Result.succeed(reordered)
    : Result.fail({ kind: "stale-form" });
}

function applyFormMutation(
  forms: NotionForm[],
  mutation: FormMutation
): NotionResult<NotionForm[]> {
  if (mutation.operation === "reorder") {
    return reorderForms(forms, mutation.formIds);
  }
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
      withToken((token) => createOptionForDestination(token, request)),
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
      withToken((token) => readNotionDatabaseSchema(token, request)),
      sendResponse,
      { kind: "network" }
    ),
  notionListDatabases: (
    request: RequestFor<"notionListDatabases">,
    sendResponse: RuntimeSendResponse
  ) =>
    sendNotionResponse(
      withToken((token) => readNotionDatabaseList(token, request)),
      sendResponse,
      { kind: "network" }
    ),
  notionMutateForm: (
    request: RequestFor<"notionMutateForm">,
    sendResponse: RuntimeSendResponse
  ) =>
    sendNotionResponse(
      queueFormOperation(() => mutateForms(request.mutation)),
      sendResponse,
      STORAGE_ERROR
    ),
  notionOverwritePage: (
    request: RequestFor<"notionOverwritePage">,
    sendResponse: RuntimeSendResponse
  ) =>
    sendNotionResponse(overwritePageForForm(request), sendResponse, {
      kind: "unknown-outcome",
    }),
  notionReadForms: (_request, sendResponse) =>
    sendNotionResponse(
      queueFormOperation(readForms),
      sendResponse,
      STORAGE_ERROR
    ),
  notionResolveDestinations: (request, sendResponse) =>
    sendNotionResponse(
      withToken((token) => readNotionDestinations(token, request)),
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
