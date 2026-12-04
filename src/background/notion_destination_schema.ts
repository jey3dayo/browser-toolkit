import { Result } from "@praha/byethrow";
import { safeParse } from "valibot";
import {
  NotionApiSourceSchema,
  type NotionDatabaseDestination,
  NotionDatabaseDestinationSchema,
  type NotionDatabaseSchema,
} from "@/schemas/notion";
import {
  fetchNotionDatabase,
  isSourceParentType,
} from "./notion_destination_fetch";
import {
  type ApiResponse,
  classifyHttpError,
  type NotionResult,
  requestNotionAs,
} from "./notion_http";
import type { NotionRequestPriority } from "./notion_request_lane";

type NotionSourceSchema = Pick<
  NotionDatabaseSchema,
  "databaseId" | "dataSourceId" | "properties"
>;

export function parseNotionSourceSchema(
  { json, response }: ApiResponse,
  token: string,
  { databaseId, dataSourceId }: NotionDatabaseDestination,
  privateValues: readonly string[] = []
): NotionResult<NotionSourceSchema> {
  if (!response.ok) {
    return Result.fail(
      classifyHttpError({ json, response }, token, privateValues)
    );
  }
  return readNotionSourceSchema(json, { databaseId, dataSourceId });
}

export function readNotionSourceSchema(
  json: unknown,
  { databaseId, dataSourceId }: NotionDatabaseDestination
): NotionResult<NotionSourceSchema> {
  const parsed = safeParse(NotionApiSourceSchema, json);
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
  return Result.succeed({
    databaseId,
    dataSourceId,
    properties: source.properties,
  });
}

export async function fetchNotionSourceSchema(
  token: string,
  destination: NotionDatabaseDestination,
  priority: NotionRequestPriority = "foreground"
): Promise<NotionResult<NotionSourceSchema>> {
  const target = safeParse(NotionDatabaseDestinationSchema, destination);
  if (!target.success) {
    return Result.fail({ kind: "invalid-request" });
  }
  const result = await requestNotionAs(
    priority,
    token,
    `/v1/data_sources/${target.output.dataSourceId}`
  );
  if (Result.isFailure(result)) {
    return result;
  }
  return parseNotionSourceSchema(result.value, token, target.output);
}

export async function getNotionDatabaseSchema(
  token: string,
  destination: NotionDatabaseDestination,
  includeDatabaseUrl = false,
  priority: NotionRequestPriority = "foreground"
): Promise<NotionResult<NotionDatabaseSchema>> {
  const schema = await fetchNotionSourceSchema(token, destination, priority);
  if (Result.isFailure(schema)) {
    return schema;
  }
  const databaseUrl = includeDatabaseUrl
    ? (await fetchNotionDatabase(token, schema.value.databaseId, { priority }))
        ?.url
    : undefined;
  return Result.succeed({
    ...schema.value,
    ...(databaseUrl && { databaseUrl }),
  });
}
