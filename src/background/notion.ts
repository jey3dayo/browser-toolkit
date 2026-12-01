import { Result } from "@praha/byethrow";
import { type InferOutput, is, safeParse } from "valibot";
import {
  isAllowedApiOrigin,
  NOTION_API_ORIGIN,
} from "@/constants/api-endpoints";
import {
  NotionApiBlockSchema,
  NotionApiBotSchema,
  NotionApiDatabaseSchema,
  NotionApiErrorSchema,
  NotionApiPageSchema,
  NotionApiPageTitleSchema,
  NotionApiSearchSchema,
  NotionApiSourceSchema,
  type NotionConnection,
  NotionCoverUrlSchema,
  type NotionCreatedPage,
  type NotionCreatePageInput,
  NotionCreatePageInputSchema,
  type NotionDatabaseDestination,
  NotionDatabaseDestinationSchema,
  type NotionDatabaseOption,
  type NotionDatabaseSchema,
  NotionDateSchema,
  type NotionError,
  type NotionForm,
  NotionMultiSelectSchema,
  type NotionProperty,
  type NotionPropertyValue,
  NotionTextSchema,
  NotionTitleSchema,
  NotionWebUrlSchema,
} from "@/schemas/notion";
import {
  notionDestinationDetails,
  notionDestinationId,
  notionDestinationKey,
} from "@/utils/notion_destination";

const NOTION_VERSION = "2026-03-11";
const NOTION_TIMEOUT_MS = 25_000;
const NOTION_MAX_BODY_BYTES = 500_000;
const MAX_NOTION_PARENT_BLOCKS = 10;
const HTTP_SECONDS = /^\d+$/u;
const HTTP_DATE = /^[a-z]{3}, \d{2} [a-z]{3} \d{4} \d{2}:\d{2}:\d{2} GMT$/iu;
const SECRET_IN_MESSAGE =
  /\b(?:bearer\s+[^\s,;]+|(?:secret|ntn)_[\w-]+)|https?:\/\/[^\s"'<>]+/giu;
const QUOTED_VALUE = /"[^"\r\n]*"|'[^'\r\n]*'|`[^`\r\n]*`/gu;
const REDACTED = "[伏字]";

type NotionPath =
  | "/v1/users/me"
  | "/v1/search"
  | "/v1/pages"
  | `/v1/blocks/${string}`
  | `/v1/databases/${string}`
  | `/v1/data_sources/${string}`
  | `/v1/pages/${string}`;
type NotionResult<T> = Result.Result<T, NotionError>;

type ApiResponse = {
  json: unknown;
  response: Response;
};

async function requestNotion(
  token: string,
  path: NotionPath,
  body?: string
): Promise<NotionResult<ApiResponse>> {
  const url = `${NOTION_API_ORIGIN}${path}`;
  if (!isAllowedApiOrigin(url)) {
    return Result.fail({ kind: "invalid-request" });
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), NOTION_TIMEOUT_MS);
  try {
    const headers = new Headers({
      Authorization: `Bearer ${token}`,
      "Notion-Version": NOTION_VERSION,
    });
    if (body !== undefined) {
      headers.set("Content-Type", "application/json");
    }
    const response = await fetch(url, {
      body,
      cache: "no-store",
      credentials: "omit",
      headers,
      method: body === undefined ? "GET" : "POST",
      redirect: "error",
      signal: controller.signal,
    });
    const json: unknown = await response.json().catch(() => null);
    return Result.succeed({ json, response });
  } catch {
    return Result.fail({ kind: "network" });
  } finally {
    clearTimeout(timeout);
  }
}

function getRetryAt(value: string | null): string | undefined {
  if (value === null) {
    return undefined;
  }
  if (HTTP_SECONDS.test(value)) {
    const retryDate = new Date(Date.now() + Number(value) * 1000);
    return Number.isNaN(retryDate.getTime())
      ? undefined
      : retryDate.toISOString();
  }
  if (HTTP_DATE.test(value)) {
    const retryDate = new Date(value);
    if (
      !Number.isNaN(retryDate.getTime()) &&
      retryDate.toUTCString() === value
    ) {
      return retryDate.toISOString();
    }
  }
  return undefined;
}

function redactMessage(
  message: string,
  privateValues: readonly string[]
): string {
  let redacted = message;
  for (const value of privateValues) {
    if (value) {
      const escaped = JSON.stringify(value).slice(1, -1);
      redacted = redacted
        .replaceAll(escaped, REDACTED)
        .replaceAll(value, REDACTED);
    }
  }
  return redacted
    .replaceAll(SECRET_IN_MESSAGE, REDACTED)
    .replaceAll(QUOTED_VALUE, REDACTED)
    .replaceAll(/\s+/gu, " ")
    .trim()
    .slice(0, 300);
}

const HTTP_ERROR_KIND: Readonly<Partial<Record<number, NotionError["kind"]>>> =
  {
    401: "unauthorized",
    403: "forbidden",
    404: "not-found",
    409: "conflict",
    429: "rate-limited",
    529: "overloaded",
  };

function classifyHttpError(
  { json, response }: ApiResponse,
  token: string,
  privateValues: readonly string[] = []
): NotionError {
  const { status } = response;
  const parsed = safeParse(NotionApiErrorSchema, json);
  const apiError =
    parsed.success && parsed.output.status === status
      ? parsed.output
      : undefined;
  const code = apiError?.code;
  const message =
    apiError && redactMessage(apiError.message, [token, ...privateValues]);
  const retryAt =
    status === 429 || status === 529
      ? getRetryAt(response.headers.get("Retry-After"))
      : undefined;
  const kind =
    HTTP_ERROR_KIND[status] ??
    (code === "validation_error" ? "validation" : "http");
  return {
    kind,
    status,
    ...(code && redactMessage(code, [token]) === code && { code }),
    ...(message && { message }),
    ...(retryAt && { retryAt }),
  };
}

export async function testNotionConnection(
  token: string
): Promise<NotionResult<NotionConnection>> {
  const result = await requestNotion(token, "/v1/users/me");
  if (Result.isFailure(result)) {
    return result;
  }
  if (!result.value.response.ok) {
    return Result.fail(classifyHttpError(result.value, token));
  }
  const parsed = safeParse(NotionApiBotSchema, result.value.json);
  if (!parsed.success) {
    return Result.fail({ kind: "invalid-response" });
  }
  const { id: botId, name } = parsed.output;
  return Result.succeed(name ? { botId, name } : { botId });
}

function isSourceParentType(type: string): boolean {
  return type === "database_id" || type === "data_source_id";
}

function joinPlainText(
  parts: readonly { plain_text: string }[] | undefined
): string {
  return (
    parts
      ?.map(({ plain_text }) => plain_text)
      .join("")
      .trim() ?? ""
  );
}

type RawNotionSource = NotionDatabaseDestination & { ownTitle?: string };
type NotionDatabaseSearch = {
  incomplete: boolean;
  options: NotionDatabaseOption[];
};

type NotionDatabaseInfo = {
  parentLabel: string | undefined;
  sourceNames: Map<string, string>;
  title: string;
  url?: string;
};

async function fetchParentPageTitle(
  token: string,
  pageId: string
): Promise<string | undefined> {
  const result = await requestNotion(token, `/v1/pages/${pageId}`);
  if (Result.isFailure(result) || !result.value.response.ok) {
    return undefined;
  }
  const parsed = safeParse(NotionApiPageTitleSchema, result.value.json);
  if (!parsed.success || parsed.output.id !== pageId) {
    return undefined;
  }
  for (const property of Object.values(parsed.output.properties)) {
    if (property.type === "title") {
      return joinPlainText(property.title);
    }
  }
  return "";
}

async function fetchContainingPageTitle(
  token: string,
  parent: InferOutput<typeof NotionApiDatabaseSchema>["parent"],
  visited = new Set<string>()
): Promise<string | undefined> {
  if (!parent || parent.type === "workspace") {
    return "";
  }
  if (parent.type === "page_id" && parent.page_id) {
    return fetchParentPageTitle(token, parent.page_id);
  }
  const blockId = parent.block_id;
  if (
    parent.type !== "block_id" ||
    !blockId ||
    visited.has(blockId) ||
    visited.size >= MAX_NOTION_PARENT_BLOCKS
  ) {
    return undefined;
  }
  visited.add(blockId);
  const result = await requestNotion(token, `/v1/blocks/${blockId}`);
  if (Result.isFailure(result) || !result.value.response.ok) {
    return undefined;
  }
  const parsed = safeParse(NotionApiBlockSchema, result.value.json);
  if (
    !parsed.success ||
    parsed.output.id !== blockId ||
    parsed.output.in_trash
  ) {
    return undefined;
  }
  return fetchContainingPageTitle(token, parsed.output.parent, visited);
}

async function fetchNotionDatabase(token: string, databaseId: string) {
  const result = await requestNotion(token, `/v1/databases/${databaseId}`);
  if (Result.isFailure(result) || !result.value.response.ok) {
    return;
  }
  const parsed = safeParse(NotionApiDatabaseSchema, result.value.json);
  if (
    !parsed.success ||
    parsed.output.id !== databaseId ||
    parsed.output.in_trash
  ) {
    return;
  }
  return parsed.output;
}

async function fetchNotionDatabaseInfo(
  token: string,
  databaseId: string
): Promise<NotionDatabaseInfo | undefined> {
  const database = await fetchNotionDatabase(token, databaseId);
  if (!database) {
    return undefined;
  }
  const { data_sources, parent, title, url } = database;
  const sourceNames = new Map<string, string>();
  for (const source of data_sources ?? []) {
    const name = source.name?.trim() ?? "";
    sourceNames.set(source.id, name);
  }
  const parentLabel = await fetchContainingPageTitle(token, parent);
  return { parentLabel, sourceNames, title: joinPlainText(title), url };
}

function visibleDestinationName(option: NotionDatabaseOption): string {
  const details = notionDestinationDetails(
    option.label,
    option.sourceName,
    option.parentLabel
  );
  return notionDestinationKey(option.label, details);
}

function composeDestinationLabels(
  sources: readonly RawNotionSource[],
  infos: ReadonlyMap<string, NotionDatabaseInfo | undefined>
): NotionDatabaseOption[] {
  const composed = sources.flatMap((source) => {
    const info = infos.get(source.databaseId);
    if (!(info?.title && info.sourceNames.has(source.dataSourceId))) {
      return [];
    }
    const sourceName =
      info.sourceNames.get(source.dataSourceId) || source.ownTitle;
    return [
      {
        databaseId: source.databaseId,
        dataSourceId: source.dataSourceId,
        label: info.title,
        ...(info.parentLabel && { parentLabel: info.parentLabel }),
        ...(info.url && { url: info.url }),
        ...(sourceName && { sourceName }),
      },
    ];
  });
  const visibleNameCounts = new Map<string, number>();
  for (const option of composed) {
    const visibleName = visibleDestinationName(option);
    visibleNameCounts.set(
      visibleName,
      (visibleNameCounts.get(visibleName) ?? 0) + 1
    );
  }
  return composed.filter(
    (option) => visibleNameCounts.get(visibleDestinationName(option)) === 1
  );
}

async function resolveNotionOptions(
  token: string,
  sources: readonly RawNotionSource[]
): Promise<NotionDatabaseSearch> {
  const databaseIds = [...new Set(sources.map(({ databaseId }) => databaseId))];
  const infos = new Map(
    await Promise.all(
      databaseIds.map(
        async (databaseId) =>
          [
            databaseId,
            await fetchNotionDatabaseInfo(token, databaseId),
          ] as const
      )
    )
  );
  return {
    incomplete: [...infos.values()].some(
      (info) => info?.parentLabel === undefined
    ),
    options: composeDestinationLabels(sources, infos),
  };
}

export async function resolveNotionDestinations(
  token: string,
  destinations: NotionDatabaseDestination[]
): Promise<NotionResult<NotionDatabaseOption[]>> {
  const sources = [
    ...new Map(
      destinations.map((destination) => [
        notionDestinationId(destination),
        destination,
      ])
    ).values(),
  ];
  const { options } = await resolveNotionOptions(token, sources);
  return Result.succeed(options);
}

async function finishNotionSearch(
  token: string,
  sources: Map<string, RawNotionSource>,
  error?: NotionError
): Promise<NotionResult<NotionDatabaseSearch>> {
  if (error && sources.size === 0) {
    return Result.fail(error);
  }
  const search = await resolveNotionOptions(token, [...sources.values()]);
  return Result.succeed({
    ...search,
    incomplete: search.incomplete || Boolean(error),
  });
}

async function collectNotionSources(
  token: string,
  sources: Map<string, RawNotionSource>,
  seenCursors: Set<string>,
  cursor?: string
): Promise<NotionResult<NotionDatabaseSearch>> {
  const body = JSON.stringify({
    filter: { property: "object", value: "data_source" },
    start_cursor: cursor,
  });
  const result = await requestNotion(token, "/v1/search", body);
  if (Result.isFailure(result)) {
    return finishNotionSearch(token, sources, result.error);
  }
  if (!result.value.response.ok) {
    return finishNotionSearch(
      token,
      sources,
      classifyHttpError(result.value, token)
    );
  }
  const parsed = safeParse(NotionApiSearchSchema, result.value.json);
  if (!parsed.success) {
    return finishNotionSearch(token, sources, { kind: "invalid-response" });
  }
  const { has_more, next_cursor, results } = parsed.output;
  for (const source of results) {
    const { id: dataSourceId, parent } = source;
    if (
      source.in_trash === false &&
      parent?.database_id &&
      isSourceParentType(parent.type) &&
      !sources.has(dataSourceId)
    ) {
      sources.set(dataSourceId, {
        databaseId: parent.database_id,
        dataSourceId,
        ownTitle: joinPlainText(source.title),
      });
    }
  }
  if (!has_more) {
    return finishNotionSearch(token, sources);
  }
  if (!next_cursor || seenCursors.has(next_cursor)) {
    return finishNotionSearch(token, sources, { kind: "invalid-response" });
  }
  seenCursors.add(next_cursor);
  return collectNotionSources(token, sources, seenCursors, next_cursor);
}

export function listNotionDatabases(
  token: string
): Promise<NotionResult<NotionDatabaseSearch>> {
  return collectNotionSources(token, new Map(), new Set());
}

export async function getNotionDatabaseSchema(
  token: string,
  destination: NotionDatabaseDestination,
  includeDatabaseUrl = false
): Promise<NotionResult<NotionDatabaseSchema>> {
  const target = safeParse(NotionDatabaseDestinationSchema, destination);
  if (!target.success) {
    return Result.fail({ kind: "invalid-request" });
  }
  const { databaseId, dataSourceId } = target.output;
  const result = await requestNotion(token, `/v1/data_sources/${dataSourceId}`);
  if (Result.isFailure(result)) {
    return result;
  }
  if (!result.value.response.ok) {
    return Result.fail(classifyHttpError(result.value, token));
  }
  const parsed = safeParse(NotionApiSourceSchema, result.value.json);
  if (!parsed.success) {
    return Result.fail({ kind: "invalid-response" });
  }
  const source = parsed.output;
  if (
    source.id !== dataSourceId ||
    source.parent.database_id !== databaseId ||
    !isSourceParentType(source.parent.type) ||
    source.in_trash ||
    source.properties.filter(({ type }) => type === "title").length !== 1
  ) {
    return Result.fail({ kind: "unavailable-destination" });
  }
  if (
    new Set(source.properties.map(({ id }) => id)).size !==
    source.properties.length
  ) {
    return Result.fail({ kind: "invalid-response" });
  }
  const databaseUrl = includeDatabaseUrl
    ? (await fetchNotionDatabase(token, databaseId))?.url
    : undefined;
  return Result.succeed({
    databaseId,
    dataSourceId,
    properties: source.properties,
    ...(databaseUrl && { databaseUrl }),
  });
}

function textElement(content: string, url?: string) {
  return { text: { content, ...(url && { link: { url } }) }, type: "text" };
}
type OptionId = { id: string };
type PropertyWrite =
  | { title: ReturnType<typeof textElement>[] }
  | { rich_text: ReturnType<typeof textElement>[] }
  | { url: string }
  | { select: OptionId }
  | { multi_select: OptionId[] }
  | { status: OptionId }
  | { checkbox: boolean }
  | { date: { start: string } };

function encodeProperty(
  property: NotionProperty,
  input: NotionPropertyValue
): PropertyWrite | undefined {
  const { type, value } = input;
  switch (type) {
    case "title":
      return undefined;
    case "rich_text":
      return is(NotionTextSchema, value)
        ? { rich_text: [textElement(value)] }
        : undefined;
    case "url":
      return is(NotionWebUrlSchema, value) ? { url: value } : undefined;
    case "date":
      return is(NotionDateSchema, value)
        ? { date: { start: value } }
        : undefined;
    case "checkbox":
      return { checkbox: value };
    case "select":
      return property.type === "select" &&
        property.options.some(({ id }) => id === value)
        ? { select: { id: value } }
        : undefined;
    case "status":
      return property.type === "status" &&
        property.options.some(({ id }) => id === value)
        ? { status: { id: value } }
        : undefined;
    case "multi_select": {
      if (
        property.type !== "multi_select" ||
        !is(NotionMultiSelectSchema, value)
      ) {
        return undefined;
      }
      const options = new Set(property.options.map(({ id }) => id));
      return value.every((id) => options.has(id))
        ? { multi_select: value.map((id) => ({ id })) }
        : undefined;
    }
    default:
      return undefined;
  }
}

function isEmptyPropertyValue(value: NotionPropertyValue["value"]): boolean {
  return value === "" || (Array.isArray(value) && value.length === 0);
}

function validateClipDestination(
  propertyById: ReadonlyMap<string, NotionProperty>,
  title: NotionProperty,
  form: NotionForm,
  input: NotionCreatePageInput
): NotionError | undefined {
  if (input.titlePropertyId && input.titlePropertyId !== title.id) {
    return { kind: "validation", propertyId: input.titlePropertyId };
  }
  const urlId = form.urlPropertyId;
  if (urlId && propertyById.get(urlId)?.type !== "url") {
    return { kind: "unavailable-destination", propertyId: urlId };
  }
  if (!is(NotionTitleSchema, input.title)) {
    return { kind: "validation", propertyId: title.id };
  }
  if (!is(NotionWebUrlSchema, input.url)) {
    return { kind: "validation", propertyId: urlId ?? title.id };
  }
  if (
    input.coverUrl &&
    !(form.coverSource && is(NotionCoverUrlSchema, input.coverUrl))
  ) {
    return { code: "invalid_cover", kind: "validation" };
  }
}

function buildPageBody(
  schema: NotionDatabaseSchema,
  form: NotionForm,
  input: NotionCreatePageInput
): NotionResult<string> {
  const { properties, dataSourceId } = schema;
  const propertyById = new Map(
    properties.map((property) => [property.id, property])
  );
  const title = properties.find(({ type }) => type === "title");
  if (!title) {
    return Result.fail({ kind: "unavailable-destination" });
  }
  const error = validateClipDestination(propertyById, title, form, input);
  if (error) {
    return Result.fail(error);
  }
  const urlId = form.urlPropertyId;
  const writes = new Map<string, PropertyWrite>([
    [
      title.id,
      { title: [textElement(input.title, urlId ? undefined : input.url)] },
    ],
  ]);
  if (urlId) {
    writes.set(urlId, { url: input.url });
  }
  const seenIds = new Set(writes.keys());
  for (const value of input.values) {
    const { propertyId, type } = value;
    const property = propertyById.get(propertyId);
    if (!property || property.type !== type || seenIds.has(propertyId)) {
      return Result.fail({ kind: "validation", propertyId });
    }
    seenIds.add(propertyId);
    if (!isEmptyPropertyValue(value.value)) {
      const write = encodeProperty(property, value);
      if (!write) {
        return Result.fail({ kind: "validation", propertyId });
      }
      writes.set(propertyId, write);
    }
  }
  const body = JSON.stringify({
    ...(input.coverUrl && {
      cover: { external: { url: input.coverUrl }, type: "external" },
    }),
    parent: { data_source_id: dataSourceId, type: "data_source_id" },
    properties: Object.fromEntries(writes),
  });
  if (new TextEncoder().encode(body).byteLength > NOTION_MAX_BODY_BYTES) {
    return Result.fail({ kind: "validation" });
  }
  return Result.succeed(body);
}

function parseCreatedPage(
  json: unknown,
  dataSourceId: string,
  expectedPageId?: string
): NotionResult<NotionCreatedPage> {
  const parsed = safeParse(NotionApiPageSchema, json);
  if (!parsed.success) {
    return Result.fail({ kind: "unknown-outcome" });
  }
  const { id: pageId, parent, url } = parsed.output;
  if (
    (expectedPageId && (pageId !== expectedPageId || !parent)) ||
    (parent &&
      (parent.type !== "data_source_id" ||
        parent.data_source_id !== dataSourceId))
  ) {
    return Result.fail({ kind: "unknown-outcome" });
  }
  return Result.succeed({ pageId, url });
}

async function resolvePageWrite(
  token: string,
  dataSourceId: string,
  response: ApiResponse,
  input: NotionCreatePageInput
): Promise<NotionResult<NotionCreatedPage>> {
  const {
    json,
    response: { status, ok },
  } = response;
  if (ok) {
    return parseCreatedPage(json, dataSourceId);
  }
  const privateValues = [
    input.title,
    input.url,
    ...input.values.flatMap(({ value }) =>
      typeof value === "boolean" ? [] : value
    ),
  ];
  const error = classifyHttpError(response, token, privateValues);
  if (status < 500 || status === 529) {
    return Result.fail(error);
  }
  if (status === 503) {
    const parsed = safeParse(NotionApiErrorSchema, json);
    const pageId =
      parsed.success && parsed.output.status === status
        ? parsed.output.additional_data?.committed_resource_id
        : undefined;
    if (pageId) {
      const retrieved = await requestNotion(token, `/v1/pages/${pageId}`);
      if (Result.isSuccess(retrieved) && retrieved.value.response.ok) {
        const page = parseCreatedPage(
          retrieved.value.json,
          dataSourceId,
          pageId
        );
        if (Result.isSuccess(page)) {
          return page;
        }
      }
    }
  }
  return Result.fail({ ...error, kind: "unknown-outcome" });
}

export async function createNotionPage(
  token: string,
  form: NotionForm,
  input: NotionCreatePageInput
): Promise<NotionResult<NotionCreatedPage>> {
  const checked = safeParse(NotionCreatePageInputSchema, input);
  if (!checked.success) {
    return Result.fail({ kind: "invalid-request" });
  }
  const schema = await getNotionDatabaseSchema(token, form);
  if (Result.isFailure(schema)) {
    return schema;
  }
  const body = buildPageBody(schema.value, form, checked.output);
  if (Result.isFailure(body)) {
    return body;
  }
  const result = await requestNotion(token, "/v1/pages", body.value);
  if (Result.isFailure(result)) {
    return Result.fail({ kind: "unknown-outcome" });
  }
  return resolvePageWrite(
    token,
    schema.value.dataSourceId,
    result.value,
    checked.output
  );
}
