import { Result } from "@praha/byethrow";
import { is, safeParse } from "valibot";
import {
  NotionApiErrorSchema,
  NotionApiPageSchema,
  NotionContactTextSchema,
  type NotionCreatedPage,
  type NotionCreatePageInput,
  NotionCreatePageInputSchema,
  type NotionCreatePageResult,
  type NotionDatabaseSchema,
  NotionDateSchema,
  type NotionError,
  NotionExternalFileUrlSchema,
  type NotionForm,
  NotionMultiSelectSchema,
  NotionNumberSchema,
  type NotionProperty,
  type NotionPropertyValue,
  NotionTextSchema,
  NotionTitleSchema,
  NotionWebUrlSchema,
} from "@/schemas/notion";
import { missingRequiredPropertyIds } from "@/utils/notion_field_settings";
import { getNotionDatabaseSchema } from "./notion_destinations";
import { findNotionPagesByUrl } from "./notion_existing_pages";
import {
  type ApiResponse,
  classifyHttpError,
  NOTION_MAX_BODY_BYTES,
  type NotionResult,
  requestNotion,
} from "./notion_http";

function textElement(content: string, url?: string) {
  return { text: { content, ...(url && { link: { url } }) }, type: "text" };
}
type OptionId = { id: string };
type ExternalFile = {
  name: string;
  type: "external";
  external: { url: string };
};
type PropertyWrite =
  | { title: ReturnType<typeof textElement>[] }
  | { rich_text: ReturnType<typeof textElement>[] }
  | { url: string }
  | { select: OptionId }
  | { multi_select: OptionId[] }
  | { status: OptionId }
  | { checkbox: boolean }
  | { date: { start: string } }
  | { number: number }
  | { email: string }
  | { phone_number: string }
  | { files: ExternalFile[] };

function encodeFormattedText(
  type: "number" | "email" | "phone_number",
  value: string
): PropertyWrite | undefined {
  if (type === "number") {
    const parsed = safeParse(NotionNumberSchema, value);
    return parsed.success ? { number: parsed.output } : undefined;
  }
  const parsed = safeParse(NotionContactTextSchema, value);
  if (!parsed.success) {
    return undefined;
  }
  return type === "email"
    ? { email: parsed.output }
    : { phone_number: parsed.output };
}

const NOTION_FILE_NAME_LIMIT = 100;
const DANGLING_HIGH_SURROGATE = /[\uD800-\uDBFF]$/u;

function decodePathSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

function externalFileName(url: URL): string {
  const segment = url.pathname.split("/").filter(Boolean).at(-1);
  const name = segment ? decodePathSegment(segment) : url.hostname;
  return name
    .slice(0, NOTION_FILE_NAME_LIMIT)
    .replace(DANGLING_HIGH_SURROGATE, "");
}

function encodeExternalFile(value: string): PropertyWrite | undefined {
  if (!is(NotionExternalFileUrlSchema, value)) {
    return undefined;
  }
  return {
    files: [
      {
        external: { url: value },
        name: externalFileName(new URL(value)),
        type: "external",
      },
    ],
  };
}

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
    case "number":
    case "email":
    case "phone_number":
      return encodeFormattedText(type, value);
    case "files":
      return encodeExternalFile(value);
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
    !(form.coverSource && is(NotionExternalFileUrlSchema, input.coverUrl))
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
  const [missingRequiredId] = missingRequiredPropertyIds(
    properties,
    input.values,
    form.fieldSettings
  );
  if (missingRequiredId) {
    return Result.fail({ kind: "validation", propertyId: missingRequiredId });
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
  input: NotionCreatePageInput,
  allowDuplicate = false
): Promise<NotionResult<NotionCreatePageResult>> {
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
  if (form.detectExistingPages && form.urlPropertyId && !allowDuplicate) {
    const found = await findNotionPagesByUrl(
      token,
      schema.value.dataSourceId,
      form.urlPropertyId,
      checked.output.url
    );
    if (Result.isFailure(found)) {
      return Result.fail({ ...found.error, step: "existing-pages" });
    }
    if (found.value) {
      return Result.succeed(found.value);
    }
  }
  const result = await requestNotion(token, "/v1/pages", body.value);
  if (Result.isFailure(result)) {
    return Result.fail(
      result.error.kind === "network"
        ? { kind: "unknown-outcome" }
        : result.error
    );
  }
  return resolvePageWrite(
    token,
    schema.value.dataSourceId,
    result.value,
    checked.output
  );
}
