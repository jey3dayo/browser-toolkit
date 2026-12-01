import { Result } from "@praha/byethrow";
import type {
  NotionCreatedOption,
  NotionDatabaseDestination,
  NotionProperty,
} from "@/schemas/notion";
import {
  fetchNotionSourceSchema,
  parseNotionSourceSchema,
} from "./notion_destinations";
import { type NotionResult, requestNotion } from "./notion_http";

type SelectProperty = Extract<
  NotionProperty,
  { type: "select" | "multi_select" }
>;

// PATCH removes options it does not list, so each read-then-write runs alone.
let creationQueue: Promise<unknown> = Promise.resolve();

function queueOptionCreation<T>(execute: () => Promise<T>): Promise<T> {
  const operation = creationQueue.then(execute, execute);
  creationQueue = operation;
  return operation;
}

function isSelectProperty(
  property: NotionProperty | undefined
): property is SelectProperty {
  return property?.type === "select" || property?.type === "multi_select";
}

function normalizeOptionName(name: string): string {
  return name.trim().toLowerCase();
}

function findOptionId(
  { options }: SelectProperty,
  name: string
): string | undefined {
  const wanted = normalizeOptionName(name);
  return options.find((option) => normalizeOptionName(option.name) === wanted)
    ?.id;
}

async function createOption(
  token: string,
  destination: NotionDatabaseDestination,
  propertyId: string,
  name: string
): Promise<NotionResult<NotionCreatedOption>> {
  const current = await fetchNotionSourceSchema(token, destination);
  if (Result.isFailure(current)) {
    return current;
  }
  const property = current.value.properties.find(({ id }) => id === propertyId);
  if (!isSelectProperty(property)) {
    return Result.fail({ kind: "invalid-request" });
  }
  const existingId = findOptionId(property, name);
  if (existingId !== undefined) {
    return Result.succeed({
      optionId: existingId,
      properties: current.value.properties,
    });
  }
  const updated = await requestNotion(
    token,
    `/v1/data_sources/${destination.dataSourceId}`,
    JSON.stringify({
      properties: {
        [propertyId]: {
          [property.type]: {
            options: [
              ...property.options.map(({ id }) => ({ id })),
              { name: name.trim() },
            ],
          },
        },
      },
    }),
    "PATCH"
  );
  if (Result.isFailure(updated)) {
    return updated;
  }
  const schema = parseNotionSourceSchema(updated.value, token, destination, [
    name,
  ]);
  if (Result.isFailure(schema)) {
    return schema;
  }
  const createdProperty = schema.value.properties.find(
    ({ id }) => id === propertyId
  );
  const optionId = isSelectProperty(createdProperty)
    ? findOptionId(createdProperty, name)
    : undefined;
  return optionId === undefined
    ? Result.fail({ kind: "invalid-response" })
    : Result.succeed({ optionId, properties: schema.value.properties });
}

export function createNotionOption(
  token: string,
  destination: NotionDatabaseDestination,
  propertyId: string,
  name: string
): Promise<NotionResult<NotionCreatedOption>> {
  return queueOptionCreation(() =>
    createOption(token, destination, propertyId, name)
  );
}
